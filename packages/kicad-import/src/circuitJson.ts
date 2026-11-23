import type { AnyCircuitElement } from "circuit-json";
import type { KicadBoard, KicadFootprint } from "./board.ts";
import type { KicadLabel, KicadSchematic, KicadSchematicSymbol } from "./schematic.ts";
import { addDiagnostic } from "./sexpr.ts";
import { boundsCenter, boundsHeight, boundsWidth } from "./geometry.ts";
import type { KicadBoundingBox, KicadPoint } from "./geometry.ts";

/**
 * Circuit JSON is millimetres with +X right and +Y up; KiCad schematics and boards are +Y down, so
 * every point crosses `toCircuitPoint`. KiCad rotations are degrees, normalised on parse.
 */
export interface CircuitJsonInput {
  schematic?: KicadSchematic;
  board?: KicadBoard;
}

export interface CircuitJsonResult {
  circuitJson: AnyCircuitElement[];
  diagnostics: string[];
}

export function toCircuitJson(input: CircuitJsonInput): AnyCircuitElement[] {
  return toCircuitJsonResult(input).circuitJson;
}

export function toCircuitJsonResult(input: CircuitJsonInput): CircuitJsonResult {
  const diagnostics: string[] = [];
  const circuitJson: AnyCircuitElement[] = [];
  const components = collectComponents(input, diagnostics);
  const nets = new NetRegistry();

  for (const component of components.records) circuitJson.push(sourceComponent(component));

  const schematic = input.schematic;
  if (schematic) {
    for (const symbol of schematic.symbols) {
      if (!symbol.reference) continue;
      const component = components.byRef.get(symbol.reference);
      if (!component) continue;
      circuitJson.push(schematicComponent(symbol, component, diagnostics));
    }
    for (let index = 0; index < schematic.wires.length; index++) {
      const wire = schematic.wires[index];
      if (!wire || wire.points.length < 2) continue;
      circuitJson.push(
        schematicTrace(index, wire.points, junctionsOnWire(wire.points, schematic.junctions)),
      );
    }
    for (let index = 0; index < schematic.labels.length; index++) {
      const label = schematic.labels[index];
      if (!label) continue;
      const netId = nets.ensure(label.text);
      if (!netId) continue;
      circuitJson.push(sourceNet(netId, label.text));
      circuitJson.push(sourcePort(label.text, netId, index));
      circuitJson.push(schematicNetLabel(label, netId, index));
    }
  }

  const board = input.board;
  if (board) {
    for (const net of board.nets) {
      const netId = nets.ensure(net.name);
      if (netId) circuitJson.push(sourceNet(netId, net.name));
    }
    const outline = board.edgeCutsBounds;
    if (outline) {
      const copperLayers = board.layers.filter((layer) => layer.name.endsWith(".Cu")).length;
      circuitJson.push(pcbBoard(outline, board.thickness, copperLayers));
    } else {
      addDiagnostic(diagnostics, "pcb_board omitted: the board has no Edge.Cuts outline");
    }
    for (const footprint of board.footprints) {
      const component = footprint.reference ? components.byRef.get(footprint.reference) : undefined;
      if (!component) {
        addDiagnostic(
          diagnostics,
          `pcb footprint "${footprint.libraryLink}" has no reference and was skipped`,
        );
        continue;
      }
      const element = pcbComponentElement(footprint, component, diagnostics);
      if (element) circuitJson.push(element);
    }
  }

  return { circuitJson: dedupeNets(circuitJson), diagnostics };
}

interface ComponentRecord {
  ref: string;
  sourceComponentId: string;
  value?: string | undefined;
  manufacturerPartNumber?: string | undefined;
  symbol?: KicadSchematicSymbol;
  footprint?: KicadFootprint;
}

function collectComponents(
  input: CircuitJsonInput,
  diagnostics: string[],
): { records: ComponentRecord[]; byRef: Map<string, ComponentRecord> } {
  const records: ComponentRecord[] = [];
  const byRef = new Map<string, ComponentRecord>();
  const register = (ref: string): ComponentRecord => {
    const existing = byRef.get(ref);
    if (existing) return existing;
    const record: ComponentRecord = { ref, sourceComponentId: `source_component_${fragment(ref)}` };
    byRef.set(ref, record);
    records.push(record);
    return record;
  };

  for (const symbol of input.schematic?.symbols ?? []) {
    if (!symbol.reference) {
      addDiagnostic(
        diagnostics,
        `symbol "${symbol.libraryId}" has no annotated reference and was not imported`,
      );
      continue;
    }
    const record = register(symbol.reference);
    record.symbol = symbol;
    if (record.value === undefined) record.value = symbol.value;
    if (record.manufacturerPartNumber === undefined) {
      record.manufacturerPartNumber = symbol.manufacturerPartNumber;
    }
  }

  for (const footprint of input.board?.footprints ?? []) {
    if (!footprint.reference) continue;
    const record = register(footprint.reference);
    record.footprint = footprint;
    if (record.value === undefined) record.value = footprint.value;
    if (record.manufacturerPartNumber === undefined) {
      record.manufacturerPartNumber = footprint.manufacturerPartNumber;
    }
  }

  return { records, byRef };
}

function sourceComponent(component: ComponentRecord): AnyCircuitElement {
  return {
    type: "source_component",
    source_component_id: component.sourceComponentId,
    name: component.ref,
    ftype: "simple_chip",
    ...(component.value !== undefined ? { display_value: component.value } : {}),
    ...(component.manufacturerPartNumber !== undefined
      ? { manufacturer_part_number: component.manufacturerPartNumber }
      : {}),
  };
}

function schematicComponent(
  symbol: KicadSchematicSymbol,
  component: ComponentRecord,
  diagnostics: string[],
): AnyCircuitElement {
  const box = symbol.boundingBox;
  let width = box ? boundsWidth(box) : 0;
  let height = box ? boundsHeight(box) : 0;
  if (width <= 0 || height <= 0) {
    addDiagnostic(
      diagnostics,
      `schematic symbol "${symbol.libraryId}" has no drawable geometry; using a 5.08mm box`,
    );
    width = 5.08;
    height = 5.08;
  }
  if (symbol.at.rotation === 90 || symbol.at.rotation === 270) {
    [width, height] = [height, width];
  }
  if (symbol.at.rotation !== 0) {
    addDiagnostic(
      diagnostics,
      `schematic_component has no rotation field; "${component.ref}" is placed axis-aligned`,
    );
  }
  return {
    type: "schematic_component",
    schematic_component_id: `schematic_component_${fragment(component.ref)}`,
    source_component_id: component.sourceComponentId,
    center: toCircuitPoint(symbol.at),
    size: { width, height },
    is_box_with_pins: false,
    ...(component.value !== undefined ? { symbol_display_value: component.value } : {}),
    metadata: { kicad_symbol: { symbolName: symbol.libraryId } },
  };
}

function schematicTrace(
  index: number,
  points: readonly KicadPoint[],
  junctions: readonly KicadPoint[],
): AnyCircuitElement {
  const edges: { from: KicadPoint; to: KicadPoint }[] = [];
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1];
    const to = points[i];
    if (from && to) edges.push({ from: toCircuitPoint(from), to: toCircuitPoint(to) });
  }
  return {
    type: "schematic_trace",
    schematic_trace_id: `schematic_trace_${index}`,
    edges,
    junctions: junctions.map((point) => toCircuitPoint(point)),
  };
}

function junctionsOnWire(
  points: readonly KicadPoint[],
  junctions: readonly { at: KicadPoint }[],
): KicadPoint[] {
  return junctions
    .map((junction) => junction.at)
    .filter((junction) =>
      points.some((point, index) => {
        const next = points[index + 1];
        return next !== undefined && pointOnSegment(junction, point, next);
      }),
    );
}

function sourceNet(netId: string, name: string): AnyCircuitElement {
  return {
    type: "source_net",
    source_net_id: netId,
    name,
    member_source_group_ids: [],
  };
}

function sourcePort(name: string, netId: string, index: number): AnyCircuitElement {
  return {
    type: "source_port",
    source_port_id: `source_port_${fragment(name)}_${index}`,
    name,
    subcircuit_connectivity_map_key: netId,
  };
}

function schematicNetLabel(label: KicadLabel, netId: string, index: number): AnyCircuitElement {
  return {
    type: "schematic_net_label",
    schematic_net_label_id: `schematic_net_label_${index}`,
    source_net_id: netId,
    center: toCircuitPoint(label.at),
    anchor_side: anchorSide(label.at.rotation),
    text: label.text,
  };
}

function pcbBoard(
  outline: KicadBoundingBox,
  thickness: number | undefined,
  copperLayers: number,
): AnyCircuitElement {
  return {
    type: "pcb_board",
    pcb_board_id: "pcb_board_0",
    center: toCircuitPoint(boundsCenter(outline)),
    width: boundsWidth(outline),
    height: boundsHeight(outline),
    num_layers: Math.max(copperLayers, 2),
    thickness: thickness ?? 1.6,
    material: "fr4",
  };
}

function pcbComponentElement(
  footprint: KicadFootprint,
  component: ComponentRecord,
  diagnostics: string[],
): AnyCircuitElement | undefined {
  const layer = pcbLayer(footprint.layer);
  if (!layer) {
    addDiagnostic(
      diagnostics,
      `pcb footprint "${component.ref}" is on unsupported layer "${footprint.layer}"`,
    );
    return undefined;
  }
  const box = footprint.boundingBox;
  if (!box) {
    addDiagnostic(diagnostics, `pcb footprint "${component.ref}" has no pads or graphics; skipped`);
    return undefined;
  }
  if (layer === "bottom" && footprint.at.rotation !== 0) {
    addDiagnostic(
      diagnostics,
      `pcb_component rotation is not mirrored for bottom-layer footprint "${component.ref}"`,
    );
  }
  return {
    type: "pcb_component",
    pcb_component_id: `pcb_component_${fragment(component.ref)}`,
    source_component_id: component.sourceComponentId,
    center: toCircuitPoint(boundsCenter(box)),
    width: boundsWidth(box),
    height: boundsHeight(box),
    layer,
    rotation: footprint.at.rotation,
    obstructs_within_bounds: false,
    metadata: {
      kicad_footprint: { footprintName: footprint.libraryLink },
    },
  };
}

type PcbLayer =
  | "top"
  | "bottom"
  | "inner1"
  | "inner2"
  | "inner3"
  | "inner4"
  | "inner5"
  | "inner6"
  | "inner7"
  | "inner8";

const INNER_LAYERS: readonly PcbLayer[] = [
  "inner1",
  "inner2",
  "inner3",
  "inner4",
  "inner5",
  "inner6",
  "inner7",
  "inner8",
];

function pcbLayer(layer: string): PcbLayer | undefined {
  if (layer === "F.Cu") return "top";
  if (layer === "B.Cu") return "bottom";
  const index = /^In(\d+)\.Cu$/.exec(layer)?.[1];
  return index === undefined ? undefined : INNER_LAYERS[Number(index) - 1];
}

class NetRegistry {
  private readonly ids = new Map<string, string>();
  private readonly used = new Set<string>();

  /** Stable `source_net` id for a name, or undefined for an unnamed net. */
  ensure(name: string): string | undefined {
    const trimmed = name.trim();
    if (!trimmed) return undefined;
    const existing = this.ids.get(trimmed);
    if (existing) return existing;
    const base = `source_net_${fragment(trimmed)}`;
    let id = base;
    for (let suffix = 2; this.used.has(id); suffix++) id = `${base}_${suffix}`;
    this.used.add(id);
    this.ids.set(trimmed, id);
    return id;
  }
}

function toCircuitPoint(point: KicadPoint): KicadPoint {
  return { x: point.x, y: -point.y };
}

function pointOnSegment(point: KicadPoint, start: KicadPoint, end: KicadPoint): boolean {
  const cross = (point.y - start.y) * (end.x - start.x) - (point.x - start.x) * (end.y - start.y);
  if (Math.abs(cross) > 1e-6) return false;
  return (
    point.x >= Math.min(start.x, end.x) - 1e-6 &&
    point.x <= Math.max(start.x, end.x) + 1e-6 &&
    point.y >= Math.min(start.y, end.y) - 1e-6 &&
    point.y <= Math.max(start.y, end.y) + 1e-6
  );
}

function anchorSide(rotation: number): "top" | "bottom" | "left" | "right" {
  switch (((Math.round(rotation / 90) % 4) + 4) % 4) {
    case 1:
      return "bottom";
    case 2:
      return "right";
    case 3:
      return "top";
    default:
      return "left";
  }
}

function fragment(value: string): string {
  return value.replace(/[^A-Za-z0-9_]+/g, "_");
}

/** The same net appears on labels and on the board; emit it once. */
function dedupeNets(elements: readonly AnyCircuitElement[]): AnyCircuitElement[] {
  const seen = new Set<string>();
  return elements.filter((element) => {
    if (element.type !== "source_net") return true;
    if (seen.has(element.source_net_id)) return false;
    seen.add(element.source_net_id);
    return true;
  });
}
