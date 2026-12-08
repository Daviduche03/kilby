import type {
  CanvasConnection,
  CanvasDocument,
  CanvasPart,
  CanvasPin,
  CanvasRotation,
} from "@kilby/contracts";
import { partBox, pinOffset } from "./canvasGeometry.ts";
import { CANVAS_SYMBOL_SCALE } from "./canvasModel.ts";
import { isKnownSymbol, symbolMeta, symbolPins, type CanvasSymbolPin } from "./canvasSymbols.ts";

/**
 * Bridges the Canvas model and tscircuit: emits readable tscircuit TSX and reads Circuit JSON
 * back. Both use millimetres with +Y up, but tscircuit's `schRotation` is counter-clockwise while
 * a Canvas rotation is clockwise, and a Canvas pin stores symbol-space coordinates for library
 * symbols instead of millimetre offsets.
 */

const INDENT = "  ";
const MAX_INLINE_LENGTH = 100;
/** tscircuit schematic coordinates are ~10 mm units; the Canvas stores millimetres. */
const SCHEMATIC_MM_PER_UNIT = 10;
const ROTATIONS: readonly CanvasRotation[] = [0, 90, 180, 270];

export interface TscircuitTsxOptions {
  /** Emit a best-effort `footprint` per symbol family. On by default. */
  readonly footprints?: boolean;
  /** Prepended to the footprint name, for example a library prefix. */
  readonly footprintPrefix?: string;
  /** Margin around the derived board size, in millimetres. */
  readonly marginMm?: number;
  /** Pin the board size instead of deriving it from the parts. */
  readonly boardSizeMm?: { readonly width: number; readonly height: number };
}

type ElementKind =
  | "resistor"
  | "capacitor"
  | "inductor"
  | "led"
  | "diode"
  | "battery"
  | "chip"
  | "pinheader"
  | "switch";

interface JsxElement {
  readonly tag: string;
  readonly attributes: ReadonlyArray<readonly [string, string]>;
}

/** Only ground and supply flags become nets; a no-connect flag has no tscircuit equivalent. */
const NET_ANNOTATION = /^(?:bridged_ground|digital_ground|ground|tilted_ground|vcc|rail)/;
const SAFE_PIN_NAME = /^[A-Za-z_][A-Za-z0-9_+\-~]*$/;

const compareRefs = (left: string, right: string): number =>
  left.localeCompare(right, "en", { numeric: true });

const formatNumber = (value: number): string => {
  const rounded = Math.round(value * 1000) / 1000;
  return String(Object.is(rounded, -0) ? 0 : rounded);
};

const jsxNumber = (value: number): string => `{${formatNumber(value)}}`;

const jsxText = (value: string): string =>
  /^[^"<>{}\n]*$/.test(value) ? `"${value}"` : `{${JSON.stringify(value)}}`;

const elementKind = (part: CanvasPart): ElementKind => {
  const name = part.symbol.toLowerCase();
  if (name.includes("led")) return "led";
  if (name.includes("diode")) return "diode";
  if (name.includes("pinheader") || name.includes("pin_header")) return "pinheader";
  if (name.includes("switch") || name.includes("button")) return "switch";
  if (name.startsWith("battery")) return "battery";
  // A generic box with every pin on one side is a connector, not a chip.
  if (
    part.symbol === "" &&
    part.pins.length >= 2 &&
    part.pins.every((pin) => pin.facing === part.pins[0]?.facing)
  ) {
    return "pinheader";
  }
  switch (symbolMeta(part.symbol).prefix) {
    case "R":
      return "resistor";
    case "C":
      return "capacitor";
    case "L":
    case "FB":
      return "inductor";
    default:
      return "chip";
  }
};

const netName = (part: CanvasPart): string | null => {
  if (!NET_ANNOTATION.test(part.symbol.toLowerCase())) return null;
  const label = part.value.trim() || symbolMeta(part.symbol).value;
  const name = label.replace(/[^A-Za-z0-9_]/g, "_");
  return name === "" ? null : name;
};

const footprintFor = (kind: ElementKind, pinCount: number, prefix: string): string | null => {
  switch (kind) {
    case "resistor":
    case "capacitor":
      return `${prefix}0402`;
    case "inductor":
    case "led":
      return `${prefix}0603`;
    case "diode":
      return `${prefix}sod123`;
    case "battery":
      return null;
    case "pinheader":
      return pinCount >= 2 ? `${prefix}pinrow${pinCount}` : null;
    case "switch":
      return `${prefix}smdpushbutton`;
    case "chip":
      if (pinCount === 0 || pinCount > 16) return null;
      return `${prefix}${pinCount <= 8 ? "soic8" : "soic16"}`;
  }
};

interface ResolvedPin {
  readonly selector: string;
  readonly number: number;
  readonly label: { readonly key: string; readonly name: string } | null;
}

const resolvePins = (part: CanvasPart): ResolvedPin[] => {
  const used = new Set<number>();
  let next = 1;
  return part.pins.map((pin) => {
    let number = pin.number;
    if (number === undefined || number < 1 || used.has(number)) {
      while (used.has(next)) next += 1;
      number = next;
    }
    used.add(number);
    const key = `pin${number}`;
    if (/^\d+$/.test(pin.name)) return { selector: `pin${pin.name}`, number, label: null };
    return {
      selector: SAFE_PIN_NAME.test(pin.name) ? pin.name : key,
      number,
      label: { key, name: pin.name },
    };
  });
};

const selectorForPin = (part: CanvasPart, pin: CanvasPin): string => {
  const index = part.pins.indexOf(pin);
  return resolvePins(part)[index]?.selector ?? pin.name;
};

const renderPinLabels = (labels: ReadonlyArray<{ readonly key: string; readonly name: string }>) =>
  `{{ ${labels.map(({ key, name }) => `${key}: ${JSON.stringify(name)}`).join(", ")} }}`;

const partElement = (part: CanvasPart, options: TscircuitTsxOptions): JsxElement | null => {
  if (symbolMeta(part.symbol).isAnnotation) return null;
  const kind = elementKind(part);
  const pins = resolvePins(part);
  const labels = pins.flatMap((pin) => (pin.label === null ? [] : [pin.label]));
  const pinCount = pins.reduce((max, pin) => Math.max(max, pin.number), 0);
  const attributes: Array<readonly [string, string]> = [["name", jsxText(part.ref)]];
  const meta = symbolMeta(part.symbol);
  const defaultValue = meta.kind === "Passive" || meta.kind === "Semiconductor" ? meta.value : "";
  const value = part.value.trim() || defaultValue;
  if (value !== "") {
    switch (kind) {
      case "resistor":
        attributes.push(["resistance", jsxText(value)]);
        break;
      case "capacitor":
        attributes.push(["capacitance", jsxText(value)]);
        break;
      case "inductor":
        attributes.push(["inductance", jsxText(value)]);
        break;
      case "battery":
        attributes.push(["voltage", jsxText(value)]);
        break;
      case "chip":
        attributes.push(["manufacturerPartNumber", jsxText(value)]);
        break;
      case "switch":
        attributes.push(["mpn", jsxText(value)]);
        break;
      default:
        break;
    }
  }
  if (kind === "switch") attributes.push(["type", jsxText("spst")]);
  const footprint =
    options.footprints === false || (kind === "chip" && meta.kind !== "IC")
      ? null
      : footprintFor(kind, pinCount, options.footprintPrefix ?? "");
  if (footprint !== null) attributes.push(["footprint", jsxText(footprint)]);
  if (pinCount > 0 && (kind === "chip" || kind === "pinheader")) {
    attributes.push(["pinCount", jsxNumber(pinCount)]);
  }
  if (labels.length > 0) attributes.push(["pinLabels", renderPinLabels(labels)]);
  attributes.push(
    ["schX", jsxNumber(part.x / SCHEMATIC_MM_PER_UNIT)],
    ["schY", jsxNumber(part.y / SCHEMATIC_MM_PER_UNIT)],
  );
  const rotation = part.rotation ?? 0;
  if (rotation !== 0) attributes.push(["schRotation", jsxNumber(-rotation)]);
  return { tag: kind, attributes };
};

const renderElement = (element: JsxElement, indent: string): string => {
  const inline = `${indent}<${element.tag}${element.attributes
    .map(([name, value]) => ` ${name}=${value}`)
    .join("")} />`;
  if (inline.length <= MAX_INLINE_LENGTH) return inline;
  const nested = element.attributes.map(([name, value]) => `${indent}${INDENT}${name}=${value}`);
  return `${indent}<${element.tag}\n${nested.join("\n")}\n${indent}/>`;
};

const deriveBoardSize = (
  parts: readonly CanvasPart[],
  marginMm: number,
): { readonly width: number; readonly height: number } => {
  const physical = parts.filter((part) => !symbolMeta(part.symbol).isAnnotation);
  if (physical.length === 0) return { width: 40, height: 30 };
  // Canvas positions are schematic millimetres, not PCB placement. Size the board from the parts
  // instead of stretching it across the schematic sheet.
  const area = physical.reduce((sum, part) => {
    const box = partBox(part);
    return sum + box.width * box.height;
  }, 0);
  const width = Math.max(40, Math.ceil(Math.sqrt(area) * 1.5 + marginMm));
  return { width, height: Math.max(30, Math.ceil(width * 0.75)) };
};

const resolveEndpoint = (
  key: string,
  partsByRef: ReadonlyMap<string, CanvasPart>,
  nets: Set<string>,
): string | null => {
  const dot = key.indexOf(".");
  if (dot <= 0 || dot === key.length - 1) return null;
  const ref = key.slice(0, dot);
  const pinName = key.slice(dot + 1);
  const part = partsByRef.get(ref);
  if (part === undefined) return null;
  const net = netName(part);
  if (net !== null) {
    nets.add(net);
    return `net.${net}`;
  }
  if (symbolMeta(part.symbol).isAnnotation) return null;
  const pin = part.pins.find((entry) => entry.name === pinName);
  return pin === undefined ? null : `${ref}.${selectorForPin(part, pin)}`;
};

/**
 * A tscircuit TSX module for this document. Positions and rotation come from the Canvas, wires
 * become symbolic `<trace>`s, and ground/supply flags become `net.GND`/`net.VCC` trace targets.
 */
export function canvasDocumentToTscircuitTsx(
  document: CanvasDocument,
  options: TscircuitTsxOptions = {},
): string {
  const parts = [...document.parts].sort((left, right) => compareRefs(left.ref, right.ref));
  const partsByRef = new Map(parts.map((part) => [part.ref, part] as const));
  const nets = new Set<string>();
  const traces: Array<{ readonly from: string; readonly to: string }> = [];
  const seenTraces = new Set<string>();
  for (const wire of document.wires) {
    const from = resolveEndpoint(wire.from, partsByRef, nets);
    const to = resolveEndpoint(wire.to, partsByRef, nets);
    if (from === null || to === null || from === to) continue;
    const key = from < to ? `${from} ${to}` : `${to} ${from}`;
    if (seenTraces.has(key)) continue;
    seenTraces.add(key);
    traces.push({ from, to });
  }
  traces.sort(
    (left, right) => compareRefs(left.from, right.from) || compareRefs(left.to, right.to),
  );

  const lines: string[] = [];
  for (const part of parts) {
    const element = partElement(part, options);
    if (element !== null) lines.push(renderElement(element, INDENT + INDENT));
  }
  for (const net of [...nets].sort(compareRefs)) {
    lines.push(
      renderElement({ tag: "net", attributes: [["name", jsxText(net)]] }, INDENT + INDENT),
    );
  }
  for (const trace of traces) {
    lines.push(
      renderElement(
        {
          tag: "trace",
          attributes: [
            ["from", jsxText(trace.from)],
            ["to", jsxText(trace.to)],
          ],
        },
        INDENT + INDENT,
      ),
    );
  }

  const size = options.boardSizeMm ?? deriveBoardSize(parts, options.marginMm ?? 10);
  const board = `width=${jsxText(`${size.width}mm`)} height=${jsxText(`${size.height}mm`)}`;
  if (lines.length === 0) return `export default () => (\n${INDENT}<board ${board} />\n);\n`;
  return `export default () => (\n${INDENT}<board ${board}>\n${lines.join("\n")}\n${INDENT}</board>\n);\n`;
}

interface CircuitJsonPoint {
  readonly x: number;
  readonly y: number;
}

interface CircuitJsonSize {
  readonly width: number;
  readonly height: number;
}

interface CircuitJsonSourceComponent {
  readonly ref: string | null;
  readonly value: string | null;
}

interface CircuitJsonSchematicComponent {
  readonly id: string;
  readonly sourceComponentId: string | null;
  readonly center: CircuitJsonPoint;
  readonly size: CircuitJsonSize | null;
  readonly symbolName: string | null;
  readonly displayValue: string | null;
}

interface CircuitJsonSourcePort {
  readonly name: string | null;
  readonly number: number | null;
  readonly connectivityKey: string | null;
}

interface CircuitJsonSchematicPort {
  readonly id: string;
  readonly sourcePortId: string | null;
  readonly center: CircuitJsonPoint;
  readonly facing: CanvasPin["facing"] | null;
  readonly pinNumber: number | null;
  readonly label: string | null;
}

interface CircuitJsonNetLabel {
  readonly text: string;
  readonly anchor: CircuitJsonPoint;
  readonly symbolName: string | null;
  readonly sourceNetId: string | null;
}

interface CircuitJsonNet {
  readonly isGround: boolean;
  readonly isPower: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const readString = (record: Record<string, unknown>, key: string): string | null => {
  const value = record[key];
  return typeof value === "string" && value.trim() !== "" ? value : null;
};

const readNumber = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

const readPoint = (value: unknown): CircuitJsonPoint | null => {
  if (!isRecord(value)) return null;
  const x = readNumber(value["x"]);
  const y = readNumber(value["y"]);
  return x === null || y === null ? null : { x, y };
};

const readSize = (value: unknown): CircuitJsonSize | null => {
  if (!isRecord(value)) return null;
  const width = readNumber(value["width"]);
  const height = readNumber(value["height"]);
  return width === null || height === null ? null : { width, height };
};

const readFacing = (value: unknown): CanvasPin["facing"] | null =>
  value === "up" || value === "down" || value === "left" || value === "right" ? value : null;

const readStringArray = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];

const round = (value: number): number => Math.round(value * 1e6) / 1e6;

const facingOf = (x: number, y: number): CanvasPin["facing"] =>
  Math.abs(x) >= Math.abs(y) ? (x >= 0 ? "right" : "left") : y >= 0 ? "up" : "down";

const canvasSymbolFor = (name: string | null, size: CircuitJsonSize | null): string => {
  if (name === null) return "";
  if (isKnownSymbol(name)) return name;
  const orientation = size !== null && size.height > size.width ? "up" : "right";
  for (const candidate of [`${name}_${orientation}`, `${name}_right`]) {
    if (isKnownSymbol(candidate)) return candidate;
  }
  return "";
};

interface MatchedPin {
  readonly pin: CanvasSymbolPin;
  readonly port: CircuitJsonSchematicPort;
}

const inferRotation = (
  symbol: string,
  matched: readonly MatchedPin[],
  center: CircuitJsonPoint,
): CanvasRotation => {
  if (matched.length === 0) return 0;
  const probe: CanvasPart = { ref: "probe", value: "", symbol, x: center.x, y: center.y, pins: [] };
  let best: CanvasRotation = 0;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const rotation of ROTATIONS) {
    const turned: CanvasPart = { ...probe, rotation };
    let score = 0;
    for (const { pin, port } of matched) {
      const predicted = pinOffset(turned, pin);
      const observed = { x: port.center.x - center.x, y: port.center.y - center.y };
      const predictedLength = Math.hypot(predicted.x, predicted.y);
      const observedLength = Math.hypot(observed.x, observed.y);
      if (predictedLength < 1e-9 || observedLength < 1e-9) continue;
      score +=
        (predicted.x * observed.x + predicted.y * observed.y) / (predictedLength * observedLength);
    }
    if (score > bestScore + 1e-9) {
      bestScore = score;
      best = rotation;
    }
  }
  return best;
};

const uniqueRef = (base: string, taken: Set<string>): string => {
  const clean = base.trim() === "" ? "U" : base.trim();
  let ref = clean;
  let index = 2;
  while (taken.has(ref)) {
    ref = `${clean}_${index}`;
    index += 1;
  }
  taken.add(ref);
  return ref;
};

/**
 * A best-effort Canvas document from Circuit JSON. Library symbols keep their own pin geometry
 * and rotation, while unmapped symbols become generic boxes whose pins sit at the exact
 * millimetre offsets from the component centre. Elements it cannot map are skipped.
 */
export function circuitJsonToCanvasDocument(circuitJson: readonly unknown[]): CanvasDocument {
  const sourceComponents = new Map<string, CircuitJsonSourceComponent>();
  const schematicComponents: CircuitJsonSchematicComponent[] = [];
  const sourcePorts = new Map<string, CircuitJsonSourcePort>();
  const schematicPortsByComponent = new Map<string, CircuitJsonSchematicPort[]>();
  const schematicPortsById = new Map<string, CircuitJsonSchematicPort>();
  const netLabels: CircuitJsonNetLabel[] = [];
  const nets = new Map<string, CircuitJsonNet>();
  const sourceTraces: Array<{
    readonly id: string | null;
    readonly portIds: string[];
    readonly netIds: string[];
  }> = [];
  const schematicTraces: Array<{
    readonly sourceTraceId: string | null;
    readonly portIds: string[];
    readonly points: CircuitJsonPoint[];
  }> = [];

  for (const element of circuitJson) {
    if (!isRecord(element)) continue;
    const type = readString(element, "type");
    if (type === "source_component") {
      const id = readString(element, "source_component_id");
      if (id === null) continue;
      sourceComponents.set(id, {
        ref: readString(element, "name") ?? readString(element, "display_name"),
        // Passives carry their value as `display_resistance`/`display_capacitance`; the part number
        // is only a fallback, or a resistor would reach the simulator as "RC0805FR-074K7L".
        value:
          readString(element, "display_resistance") ??
          readString(element, "display_capacitance") ??
          readString(element, "display_inductance") ??
          readString(element, "display_value") ??
          readString(element, "manufacturer_part_number"),
      });
    } else if (type === "schematic_component") {
      const id = readString(element, "schematic_component_id");
      const center = readPoint(element["center"]);
      if (id === null || center === null) continue;
      schematicComponents.push({
        id,
        sourceComponentId: readString(element, "source_component_id"),
        center,
        size: readSize(element["size"]),
        symbolName: readString(element, "symbol_name"),
        displayValue: readString(element, "symbol_display_value"),
      });
    } else if (type === "source_port") {
      const id = readString(element, "source_port_id");
      if (id === null) continue;
      sourcePorts.set(id, {
        name: readString(element, "name"),
        number: readNumber(element["pin_number"]),
        connectivityKey: readString(element, "subcircuit_connectivity_map_key"),
      });
    } else if (type === "schematic_port") {
      const id = readString(element, "schematic_port_id");
      const center = readPoint(element["center"]);
      if (id === null || center === null) continue;
      const port: CircuitJsonSchematicPort = {
        id,
        sourcePortId: readString(element, "source_port_id"),
        center,
        facing: readFacing(element["facing_direction"]),
        pinNumber: readNumber(element["pin_number"]),
        label: readString(element, "display_pin_label"),
      };
      schematicPortsById.set(id, port);
      const componentId = readString(element, "schematic_component_id");
      if (componentId !== null) {
        const ports = schematicPortsByComponent.get(componentId);
        if (ports === undefined) schematicPortsByComponent.set(componentId, [port]);
        else ports.push(port);
      }
    } else if (type === "source_net") {
      const id = readString(element, "source_net_id");
      if (id === null) continue;
      nets.set(id, {
        isGround: element["is_ground"] === true,
        isPower: element["is_power"] === true,
      });
    } else if (type === "schematic_net_label") {
      const anchor = readPoint(element["anchor_position"]) ?? readPoint(element["center"]);
      const text = readString(element, "text");
      if (anchor === null || text === null) continue;
      netLabels.push({
        text,
        anchor,
        symbolName: readString(element, "symbol_name"),
        sourceNetId: readString(element, "source_net_id"),
      });
    } else if (type === "source_trace") {
      sourceTraces.push({
        id: readString(element, "source_trace_id"),
        portIds: readStringArray(element["connected_source_port_ids"]),
        netIds: readStringArray(element["connected_source_net_ids"]),
      });
    } else if (type === "schematic_trace") {
      const edges = Array.isArray(element["edges"]) ? element["edges"] : [];
      const portIds: string[] = [];
      const points: CircuitJsonPoint[] = [];
      for (const edge of edges) {
        if (!isRecord(edge)) continue;
        const from = readString(edge, "from_schematic_port_id");
        const to = readString(edge, "to_schematic_port_id");
        if (from !== null) portIds.push(from);
        if (to !== null) portIds.push(to);
        if (from !== null || to !== null) continue;
        for (const end of [edge["from"], edge["to"]]) {
          const point = readPoint(end);
          if (point !== null) points.push(point);
        }
      }
      schematicTraces.push({
        sourceTraceId: readString(element, "source_trace_id"),
        portIds,
        points,
      });
    }
  }

  const parts: CanvasPart[] = [];
  const takenRefs = new Set<string>();
  const pinKeysByPortId = new Map<string, string>();

  const portName = (port: CircuitJsonSchematicPort, fallback: number): string => {
    const source = port.sourcePortId === null ? undefined : sourcePorts.get(port.sourcePortId);
    return source?.name ?? port.label ?? `${fallback}`;
  };

  const portNumber = (port: CircuitJsonSchematicPort, fallback: number): number => {
    const source = port.sourcePortId === null ? undefined : sourcePorts.get(port.sourcePortId);
    const number = source?.number ?? port.pinNumber ?? fallback;
    return Number.isInteger(number) && number >= 0 ? number : fallback;
  };

  const matchingKeys = (port: CircuitJsonSchematicPort): string[] => {
    const source = port.sourcePortId === null ? undefined : sourcePorts.get(port.sourcePortId);
    const keys: string[] = [];
    if (source?.name != null) keys.push(source.name);
    if (port.label !== null) keys.push(port.label);
    const number = source?.number ?? port.pinNumber;
    if (number !== null && number !== undefined) keys.push(String(number));
    return keys;
  };

  for (const component of schematicComponents) {
    const source =
      component.sourceComponentId === null
        ? undefined
        : sourceComponents.get(component.sourceComponentId);
    const ports = [...(schematicPortsByComponent.get(component.id) ?? [])].sort(
      (left, right) => portNumber(left, 0) - portNumber(right, 0) || compareRefs(left.id, right.id),
    );
    const ref = uniqueRef(source?.ref ?? component.id, takenRefs);
    const value = source?.value ?? component.displayValue ?? "";
    const symbol = canvasSymbolFor(component.symbolName, component.size);
    const center = {
      x: round(component.center.x * SCHEMATIC_MM_PER_UNIT),
      y: round(component.center.y * SCHEMATIC_MM_PER_UNIT),
    };

    if (symbol === "") {
      const sizeMm =
        component.size === null
          ? undefined
          : round(
              (Math.max(component.size.width, component.size.height) * SCHEMATIC_MM_PER_UNIT) /
                CANVAS_SYMBOL_SCALE,
            );
      const pins: CanvasPin[] = ports.map((port, index) => {
        const name = portName(port, index + 1);
        const x = round((port.center.x - component.center.x) * SCHEMATIC_MM_PER_UNIT);
        const y = round((port.center.y - component.center.y) * SCHEMATIC_MM_PER_UNIT);
        if (port.sourcePortId !== null) pinKeysByPortId.set(port.sourcePortId, `${ref}.${name}`);
        return {
          name,
          number: portNumber(port, index + 1),
          x,
          y,
          facing: port.facing ?? facingOf(x, y),
        };
      });
      parts.push({
        ref,
        value,
        symbol,
        ...center,
        ...(sizeMm === undefined || sizeMm <= 0 ? {} : { sizeMm }),
        pins,
      });
      continue;
    }

    const canonical = symbolPins(symbol);
    if (ports.length === 0) {
      parts.push({ ref, value, symbol, ...center, pins: canonical.map((pin) => ({ ...pin })) });
      continue;
    }

    const byKey = new Map<string, CircuitJsonSchematicPort>();
    for (const port of ports) {
      for (const key of matchingKeys(port)) if (!byKey.has(key)) byKey.set(key, port);
    }
    const claimed = new Set<string>();
    const matched: MatchedPin[] = [];
    let complete = canonical.length > 0 && canonical.length === ports.length;
    for (const pin of canonical) {
      const port = byKey.get(pin.name) ?? byKey.get(String(pin.number));
      if (port === undefined || claimed.has(port.id)) {
        complete = false;
        break;
      }
      claimed.add(port.id);
      matched.push({ pin, port });
    }

    if (!complete) {
      const pins: CanvasPin[] = ports.map((port, index) => {
        const name = portName(port, index + 1);
        const x = round((port.center.x - component.center.x) * SCHEMATIC_MM_PER_UNIT);
        const y = round((port.center.y - component.center.y) * SCHEMATIC_MM_PER_UNIT);
        if (port.sourcePortId !== null) pinKeysByPortId.set(port.sourcePortId, `${ref}.${name}`);
        return {
          name,
          number: portNumber(port, index + 1),
          x,
          y,
          facing: port.facing ?? facingOf(x, y),
        };
      });
      parts.push({ ref, value, symbol: "", ...center, pins });
      continue;
    }

    const rotation = inferRotation(symbol, matched, component.center);
    const pins = matched.map(({ pin, port }) => {
      const name = portName(port, pin.number);
      if (port.sourcePortId !== null) pinKeysByPortId.set(port.sourcePortId, `${ref}.${name}`);
      return { ...pin, name };
    });
    parts.push({
      ref,
      value,
      symbol,
      ...center,
      ...(rotation === 0 ? {} : { rotation }),
      pins,
    });
  }

  const wires: CanvasConnection[] = [];
  const seenWires = new Set<string>();
  const addWire = (from: string | null, to: string | null) => {
    if (from === null || to === null || from === to) return;
    const key = from < to ? `${from}|${to}` : `${to}|${from}`;
    if (seenWires.has(key)) return;
    seenWires.add(key);
    wires.push({ from, to });
  };
  const addChain = (keys: readonly (string | null)[]) => {
    for (let index = 1; index < keys.length; index += 1) {
      addWire(keys[index - 1] ?? null, keys[index] ?? null);
    }
  };
  const keyOfPort = (sourcePortId: string | null): string | null =>
    sourcePortId === null ? null : (pinKeysByPortId.get(sourcePortId) ?? null);
  const portsByCell = new Map<string, CircuitJsonSchematicPort[]>();
  for (const port of schematicPortsById.values()) {
    const cell = `${Math.round(port.center.x * 100)}:${Math.round(port.center.y * 100)}`;
    const bucket = portsByCell.get(cell);
    if (bucket === undefined) portsByCell.set(cell, [port]);
    else bucket.push(port);
  }
  const portKeyAt = new Map<string, string | null>();
  const portIdAt = (point: CircuitJsonPoint): string | null => {
    const cx = Math.round(point.x * 100);
    const cy = Math.round(point.y * 100);
    const key = `${cx}:${cy}`;
    const cached = portKeyAt.get(key);
    if (cached !== undefined) return cached;
    let found: string | null = null;
    for (let dx = -1; dx <= 1 && found === null; dx += 1) {
      for (let dy = -1; dy <= 1 && found === null; dy += 1) {
        const bucket = portsByCell.get(`${cx + dx}:${cy + dy}`);
        if (bucket === undefined) continue;
        for (const entry of bucket) {
          if (
            Math.abs(entry.center.x - point.x) <= 0.005 &&
            Math.abs(entry.center.y - point.y) <= 0.005
          ) {
            found = entry.id;
            break;
          }
        }
      }
    }
    portKeyAt.set(key, found);
    return found;
  };

  // Nets without a `source_net` entry, such as an auto-named wire, are keyed by the subcircuit
  // connectivity key instead, and net labels reference them that way.
  const pinKeyByConnectivity = new Map<string, string>();
  for (const port of schematicPortsById.values()) {
    const source = port.sourcePortId === null ? undefined : sourcePorts.get(port.sourcePortId);
    const pinKey = port.sourcePortId === null ? undefined : pinKeysByPortId.get(port.sourcePortId);
    if (source?.connectivityKey != null && pinKey !== undefined) {
      pinKeyByConnectivity.set(source.connectivityKey, pinKey);
    }
  }

  const handledSourceTraces = new Set<string>();
  const portsByNet = new Map<string, string[]>();
  for (const trace of sourceTraces) {
    const keys = trace.portIds.map(keyOfPort);
    addChain(keys);
    for (const netId of trace.netIds) {
      const ports = portsByNet.get(netId) ?? [];
      for (const key of keys) if (key !== null) ports.push(key);
      portsByNet.set(netId, ports);
    }
    // A trace with an unresolvable port is left to its schematic_trace, whose edge coordinates
    // can still name the ports.
    if (trace.id !== null && keys.length > 0 && keys.every((key) => key !== null)) {
      handledSourceTraces.add(trace.id);
    }
  }
  // A trace to a net only names that port; chain every port that shares the net so the net
  // label's single wire joins the whole net instead of one isolated pin.
  for (const ports of portsByNet.values()) addChain(ports);
  for (const trace of schematicTraces) {
    if (trace.sourceTraceId !== null && handledSourceTraces.has(trace.sourceTraceId)) continue;
    const ids =
      trace.portIds.length > 0
        ? trace.portIds
        : trace.points.flatMap((point) => {
            const id = portIdAt(point);
            return id === null ? [] : [id];
          });
    addChain(ids.map((id) => keyOfPort(schematicPortsById.get(id)?.sourcePortId ?? null)));
  }

  for (const label of netLabels) {
    const net = label.sourceNetId === null ? undefined : nets.get(label.sourceNetId);
    const symbol =
      canvasSymbolFor(label.symbolName, null) ||
      (net?.isGround === true ? "ground_down" : net?.isPower === true ? "vcc_up" : "");
    const pins = symbol === "" ? [] : symbolPins(symbol);
    const anchorPin = pins[0];
    if (anchorPin === undefined) continue;
    const probe: CanvasPart = { ref: "", value: "", symbol, x: 0, y: 0, pins: [] };
    const offset = pinOffset(probe, anchorPin);
    const center = {
      x: round(label.anchor.x * SCHEMATIC_MM_PER_UNIT - offset.x),
      y: round(label.anchor.y * SCHEMATIC_MM_PER_UNIT - offset.y),
    };
    const ref = uniqueRef(
      label.text || (net?.isGround === true ? "GND" : net?.isPower === true ? "VCC" : "NET"),
      takenRefs,
    );
    parts.push({
      ref,
      value: label.text,
      symbol,
      ...center,
      ...(net?.isGround === true ? { isGround: true } : {}),
      ...(net?.isPower === true ? { isPower: true } : {}),
      pins: pins.map((pin) => ({ ...pin })),
    });
    const labelKey = `${ref}.${anchorPin.name}`;
    const netPins = label.sourceNetId === null ? undefined : portsByNet.get(label.sourceNetId);
    const connectivityPin =
      label.sourceNetId === null ? undefined : pinKeyByConnectivity.get(label.sourceNetId);
    const netPin = netPins?.[0] ?? connectivityPin ?? null;
    if (netPin !== null) {
      addWire(netPin, labelKey);
    } else {
      // A label with no traced net can only be attached by geometry; a wrong guess would short
      // two nets, so it stays a floating annotation pin.
      const nearest = [...schematicPortsById.values()].find(
        (port) =>
          Math.abs(port.center.x - label.anchor.x) <= 0.005 &&
          Math.abs(port.center.y - label.anchor.y) <= 0.005,
      );
      if (nearest !== undefined) addWire(keyOfPort(nearest.sourcePortId), labelKey);
    }
  }

  parts.sort((left, right) => compareRefs(left.ref, right.ref));
  wires.sort((left, right) => compareRefs(left.from, right.from) || compareRefs(left.to, right.to));
  return { revision: 0, parts, wires };
}
