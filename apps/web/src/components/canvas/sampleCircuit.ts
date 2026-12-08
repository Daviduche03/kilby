import type { CanvasPart, CanvasRotation } from "@kilby/contracts";
import {
  partBox,
  partSize,
  pinFacing,
  pinKey,
  pinOffset,
  pinPoint,
} from "@kilby/shared/canvasGeometry";
import { symbolPins, type CanvasSymbolPin } from "@kilby/shared/canvasSymbols";
import type {
  AnyCircuitElement,
  SchematicComponent,
  SchematicPort,
  SchematicTrace,
  AnySourceComponent,
  SourceNet,
  SourcePort,
  SourceTrace,
} from "circuit-json";

/**
 * The demo design as a real Circuit JSON netlist, not a picture. Coordinates are millimetres with
 * +Y up, the same frame `circuit-to-svg` draws in. When the KiCad importer lands this is replaced by
 * parsed `.kicad_sch` output; the schematic view already renders whatever netlist it is given.
 */
type KicadPin = CanvasSymbolPin;

export interface DesignPart extends CanvasPart {
  pins: KicadPin[];
}

export type PartRotation = CanvasRotation;

export { partBox, partSize, pinFacing, pinKey, pinOffset, pinPoint, symbolPins };

const PART = (
  ref: string,
  value: string,
  x: number,
  y: number,
  symbol: string,
  pins: Array<[string, number, number, number, KicadPin["facing"]]>,
): DesignPart => ({
  ref,
  value,
  x,
  y,
  symbol,
  pins: pins.map(([name, number, dx, dy, facing]) => ({ name, number, x: dx, y: dy, facing })),
});

const passive = (
  ref: string,
  value: string,
  x: number,
  y: number,
  symbolName: string,
): DesignPart => ({ ref, value, x, y, symbol: symbolName, pins: symbolPins(symbolName) });

const DEFAULT_PARTS: DesignPart[] = [
  PART("U1", "TPS62130", 0, 6, "", [
    ["VIN", 1, -7.5, 4, "left"],
    ["EN", 2, -7.5, -2, "left"],
    ["SW", 3, 7.5, 4, "right"],
    ["VOS", 4, 7.5, -2, "right"],
    ["PGND", 5, 0, -2.5, "down"],
  ]),
  passive("C1", "10 µF", -18, 10, "capacitor_up"),
  passive("R3", "100k", -11, 14, "resistor_up"),
  passive("L1", "2.2 µH", 12, 6, "inductor_right"),
  passive("C2", "22 µF", 22, 8, "capacitor_up"),
  passive("R1", "470k", 28, 0, "resistor_up"),
  passive("R2", "88.7k", 28, -8, "resistor_up"),
];

const NETS = [
  { id: "net_vin", name: "VIN", isPower: true },
  { id: "net_gnd", name: "GND", isGround: true },
  { id: "net_en", name: "EN" },
  { id: "net_sw", name: "SW" },
  { id: "net_vout", name: "VOUT", isPower: true },
  { id: "net_fb", name: "FB" },
] as const;

/** Nets a pin joins, so the drawn traces cannot drift from the model. */
const PIN_NETS: Record<string, string> = {
  "U1.VIN": "net_vin",
  "U1.EN": "net_en",
  "U1.SW": "net_sw",
  "U1.VOS": "net_fb",
  "U1.PGND": "net_gnd",
  "C1.1": "net_vin",
  "C1.2": "net_gnd",
  "R3.1": "net_vin",
  "R3.2": "net_en",
  "L1.1": "net_sw",
  "L1.2": "net_vout",
  "C2.1": "net_vout",
  "C2.2": "net_gnd",
  "R1.1": "net_vout",
  "R1.2": "net_fb",
  "R2.1": "net_fb",
  "R2.2": "net_gnd",
};

/**
 * Wires are derived from the netlist, never typed by hand: every trace starts at a real port and
 * an orthogonal trunk keeps the drawing connected. A real capture tool routes prettier, but a
 * derived wire cannot drift from the model the way a hand-placed line can.
 */
function routeNet(points: Array<{ x: number; y: number }>) {
  // Straight pin-to-pin segments: a wire that always starts and ends on a real port. A proper
  // router belongs in the layout engine; a hand-tuned trunk crosses symbol bodies and lies.
  const unique = points.filter(
    (point, index) =>
      points.findIndex((other) => other.x === point.x && other.y === point.y) === index,
  );
  unique.sort((a, b) => a.x - b.x || a.y - b.y);
  const edges: Array<{ from: { x: number; y: number }; to: { x: number; y: number } }> = [];
  for (let index = 1; index < unique.length; index += 1) {
    edges.push({ from: unique[index - 1]!, to: unique[index]! });
  }
  return edges;
}

export function buildCircuitJson(
  parts: readonly DesignPart[] = DEFAULT_PARTS,
  wires: ReadonlyArray<readonly [string, string]> = [],
  options: { readonly includeSampleNets?: boolean } = {},
): AnyCircuitElement[] {
  const elements: AnyCircuitElement[] = [];

  for (const part of parts) {
    const sourceComponent: AnySourceComponent = {
      type: "source_component",
      source_component_id: `src_${part.ref}`,
      name: part.ref,
      ftype: "simple_chip",
      manufacturer_part_number: part.value,
    };
    elements.push(sourceComponent);

    const schematicComponent: SchematicComponent = {
      type: "schematic_component",
      schematic_component_id: `sc_${part.ref}`,
      source_component_id: sourceComponent.source_component_id,
      center: { x: part.x, y: part.y },
      size: partBox(part),
      ...(part.symbol ? { symbol_name: part.symbol } : {}),
      is_box_with_pins: true,
      symbol_display_value: part.value,
    };
    elements.push(schematicComponent);

    for (const pin of part.pins) {
      const sourcePort: SourcePort = {
        type: "source_port",
        source_port_id: `sp_${part.ref}_${pin.number}`,
        source_component_id: sourceComponent.source_component_id,
        name: pin.name,
        pin_number: pin.number,
      };
      elements.push(sourcePort);

      const offset = pinOffset(part, pin);
      const schematicPort: SchematicPort = {
        type: "schematic_port",
        schematic_port_id: `scp_${part.ref}_${pin.number}`,
        source_port_id: sourcePort.source_port_id,
        schematic_component_id: schematicComponent.schematic_component_id,
        center: { x: part.x + offset.x, y: part.y + offset.y },
        facing_direction: pinFacing(part, pin),
      };
      elements.push(schematicPort);
    }
  }

  const partsByRef = new Map(parts.map((part) => [part.ref, part] as const));
  const pointOf = (key: string) => {
    const dot = key.indexOf(".");
    if (dot <= 0) return null;
    const part = partsByRef.get(key.slice(0, dot));
    const pinName = key.slice(dot + 1);
    const pin = part?.pins.find((entry) => entry.name === pinName);
    return part && pin ? pinPoint(part, pin) : null;
  };

  wires.forEach(([from, to], index) => {
    const a = pointOf(from);
    const b = pointOf(to);
    if (!a || !b) return;
    const netId = `net_w${index + 1}`;
    elements.push({
      type: "source_net",
      source_net_id: netId,
      name: `N${index + 1}`,
      member_source_group_ids: [],
    } satisfies SourceNet);
    const traceId = `st_w${index + 1}`;
    elements.push({
      type: "source_trace",
      source_trace_id: traceId,
      connected_source_net_ids: [netId],
      connected_source_port_ids: [`sp_${from.replace(".", "_")}`, `sp_${to.replace(".", "_")}`],
    } satisfies SourceTrace);
    const corner = { x: b.x, y: a.y };
    elements.push({
      type: "schematic_trace",
      schematic_trace_id: `sct_w${index + 1}`,
      source_trace_id: traceId,
      junctions: [],
      edges: [
        { from: a, to: corner },
        { from: corner, to: b },
      ],
    } satisfies SchematicTrace);
  });

  if (options.includeSampleNets !== false) {
    for (const net of NETS) {
      const sourceNet: SourceNet = {
        type: "source_net",
        source_net_id: net.id,
        name: net.name,
        member_source_group_ids: [],
        ...("isPower" in net ? { is_power: true } : {}),
        ...("isGround" in net ? { is_ground: true } : {}),
      };
      elements.push(sourceNet);
    }

    for (const net of NETS) {
      const netId = net.id;
      const points = parts.flatMap((part) =>
        part.pins
          .filter((pin) => PIN_NETS[`${part.ref}.${pin.name}`] === netId)
          .map((pin) => pinPoint(part, pin)),
      );
      const edges = routeNet(points);
      if (edges.length === 0) continue;

      const sourceTrace: SourceTrace = {
        type: "source_trace",
        source_trace_id: `st_${netId}`,
        connected_source_net_ids: [netId],
        connected_source_port_ids: Object.entries(PIN_NETS)
          .filter(([, net]) => net === netId)
          .map(([pin]) => `sp_${pin.replace(".", "_")}`),
      };
      elements.push(sourceTrace);

      const schematicTrace: SchematicTrace = {
        type: "schematic_trace",
        schematic_trace_id: `sct_${netId}`,
        source_trace_id: sourceTrace.source_trace_id,
        junctions: [],
        edges,
      };
      elements.push(schematicTrace);
    }
  }

  return elements;
}
