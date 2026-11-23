import type { CanvasPin } from "@t3tools/contracts";
import { getSvg, symbols } from "schematic-symbols";

import { CANVAS_GRID_MM } from "./canvasLayout.ts";

export interface SymbolMeta {
  /** Designator prefix: R, C, L, D, Q, U, J, SW, GND … */
  prefix: string;
  /** Sensible starting value shown in the parts list. */
  value: string;
  /** Largest edge of the drawn symbol, in millimetres. */
  sizeMm: number;
  /** Category for grouping in the parts list. */
  kind: "Passive" | "Semiconductor" | "IC" | "Power" | "Connector" | "Other";
  /** True for symbols that should not increment a designator (grounds, power flags). */
  isAnnotation?: boolean;
}

function meta(
  prefix: string,
  sizeMm: number,
  kind: SymbolMeta["kind"],
  value = prefix,
  isAnnotation = false,
): SymbolMeta {
  return Object.freeze({
    prefix,
    value,
    sizeMm,
    kind,
    ...(isAnnotation ? { isAnnotation: true } : {}),
  });
}

const DIODE = meta("D", 4, "Semiconductor", "1N4148");
const LED = meta("D", 4, "Semiconductor", "red");
const TRANSISTOR = meta("Q", 6, "Semiconductor", "2N3904");
const SWITCH = meta("SW", 6, "Other");

/** Longest-first is not required: no prefix here is a prefix of another. */
const RULES: ReadonlyArray<readonly [string, SymbolMeta]> = [
  ["resistor", meta("R", 3.5, "Passive", "10 kΩ")],
  ["boxresistor", meta("R", 3.5, "Passive", "10 kΩ")],
  ["light_dependent_resistor", meta("R", 3.5, "Passive", "10 kΩ")],
  ["potentiometer", meta("RV", 4, "Passive")],
  ["varistor", meta("RV", 4, "Passive")],
  ["capacitor", meta("C", 4, "Passive", "100 nF")],
  ["inductor", meta("L", 4, "Passive", "10 µH")],
  ["ferrite_bead", meta("FB", 3.5, "Passive")],
  ["fuse", meta("F", 4, "Passive")],
  ["crystal", meta("Y", 6, "Other")],
  ["resonator", meta("Y", 6, "Other")],
  ["transformer", meta("T", 10, "Other")],
  ["speaker", meta("LS", 10, "Other")],
  ["battery", meta("BT", 6, "Power")],
  ["current_source", meta("I", 6, "Power")],
  ["square_wave", meta("V", 6, "Power")],
  ["opamp", meta("U", 10, "IC", "LM358")],
  ["and_gate", meta("U", 10, "IC")],
  ["schmitt_trigger_inverter", meta("U", 10, "IC")],
  ["npn_bipolar_transistor", TRANSISTOR],
  ["pnp_bipolar_transistor", TRANSISTOR],
  ["darlington_pair_transistor", TRANSISTOR],
  ["unijunction_transistor", TRANSISTOR],
  ["igbt_transistor", TRANSISTOR],
  ["njfet_transistor", TRANSISTOR],
  ["pjfet_transistor", TRANSISTOR],
  ["mosfet_depletion_normally_on", TRANSISTOR],
  ["n_channel_", TRANSISTOR],
  ["p_channel_", TRANSISTOR],
  ["phototransistor_optocoupler", TRANSISTOR],
  ["diode", DIODE],
  ["led", LED],
  ["icled", LED],
  ["laser_diode", DIODE],
  ["photodiode", DIODE],
  ["avalanche_diode", DIODE],
  ["backward_diode", DIODE],
  ["constant_current_diode", DIODE],
  ["dual_series_schottky_diode", DIODE],
  ["filled_diode", DIODE],
  ["gunn_diode", DIODE],
  ["rectifier_diode", DIODE],
  ["schottky_diode", DIODE],
  ["step_recovery_diode", DIODE],
  ["tunnel_diode", DIODE],
  ["varactor_diode", DIODE],
  ["zener_diode", DIODE],
  ["diac", DIODE],
  ["triac", DIODE],
  ["silicon_controlled_rectifier", DIODE],
  ["spst_", SWITCH],
  ["spdt_", SWITCH],
  ["dpst_", SWITCH],
  ["dpdt_", SWITCH],
  ["push_button_", SWITCH],
  ["illuminated_push_button_", SWITCH],
  ["mushroom_head_", SWITCH],
  ["usbc", meta("J", 10, "Connector")],
  ["testpoint", meta("TP", 4, "Connector")],
  ["solderjumper", meta("JP", 4, "Connector")],
  ["ac_voltmeter", meta("M", 8, "Other")],
  ["dc_voltmeter", meta("M", 8, "Other")],
  ["ac_ammeter", meta("M", 8, "Other")],
  ["dc_ammeter", meta("M", 8, "Other")],
  ["frequency_meter", meta("M", 8, "Other")],
  ["power_factor_meter", meta("M", 8, "Other")],
  ["tachometer", meta("M", 8, "Other")],
  ["volt_meter", meta("M", 8, "Other")],
  ["watt_hour_meter", meta("M", 8, "Other")],
  ["wattmeter", meta("M", 8, "Other")],
  ["var_meter", meta("M", 8, "Other")],
  ["varmeter", meta("M", 8, "Other")],
  ["ground", meta("GND", 4, "Power", "GND", true)],
  ["bridged_ground", meta("GND", 4, "Power", "GND", true)],
  ["digital_ground", meta("GND", 4, "Power", "GND", true)],
  ["tilted_ground", meta("GND", 4, "Power", "GND", true)],
  ["vcc", meta("VCC", 4, "Power", "VCC", true)],
  ["rail", meta("PWR", 4, "Power", "PWR", true)],
  ["not_connected", meta("NC", 4, "Other", "NC", true)],
];

/** Unknown and blank symbols are drawn as generic IC boxes, so number them as such. */
const FALLBACK = meta("U", 14, "IC");

const metaCache = new Map<string, SymbolMeta>();

/**
 * Metadata for any symbol in the `schematic-symbols` package, matched by symbol-name prefix so a
 * new orientation or variant inherits its family's designator, value and size.
 */
export function symbolMeta(symbolName: string): SymbolMeta {
  const cached = metaCache.get(symbolName);
  if (cached) return cached;
  const name = symbolName.toLowerCase();
  const match = RULES.find(([head]) => name.startsWith(head));
  const resolved = match?.[1] ?? FALLBACK;
  metaCache.set(symbolName, resolved);
  return resolved;
}

/** "R7" for the 7th resistor placed, skipping taken refs, annotation symbols keep a stable name. */
export function nextDesignator(symbolName: string, taken: ReadonlySet<string>): string {
  const { prefix, isAnnotation } = symbolMeta(symbolName);
  if (isAnnotation) return prefix;
  let index = 1;
  while (taken.has(`${prefix}${index}`)) index += 1;
  return `${prefix}${index}`;
}

export function isKnownSymbol(symbolName: string): boolean {
  return Object.hasOwn(symbols, symbolName);
}

export type CanvasSymbolPin = CanvasPin & { readonly number: number };

interface SymbolViewBox {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
}

const viewBoxes = new Map<string, SymbolViewBox>();

const symbolViewBox = (symbolName: string): SymbolViewBox | null => {
  const cached = viewBoxes.get(symbolName);
  if (cached !== undefined) return cached;
  const symbol = symbols[symbolName as keyof typeof symbols];
  if (!symbol) return null;
  const viewBox = getSvg(symbol)
    .match(/viewBox="([^"]+)"/)?.[1]
    ?.split(/\s+/)
    .map(Number);
  if (!viewBox || viewBox.length !== 4) return null;
  const box = {
    minX: viewBox[0]!,
    minY: viewBox[1]!,
    width: viewBox[2]! || 1,
    height: viewBox[3]! || 1,
  };
  viewBoxes.set(symbolName, box);
  return box;
};

/** The pins a library symbol exposes, in the same millimetre frame the symbol is drawn in. */
export function symbolPins(symbolName: string): CanvasSymbolPin[] {
  const symbol = symbols[symbolName as keyof typeof symbols];
  if (!symbol) return [];
  const box = symbolViewBox(symbolName);
  return symbol.ports.map((port, index) => {
    const [label = String(index + 1)] = port.labels;
    const parsed = Number.parseInt(label, 10);
    // The SVG viewBox decides where the pin really sits. A port's raw y sign alone can point
    // into the symbol, which sends its wire stub the wrong way.
    const fractionX = box === null ? 0.5 + port.x / 2 : (port.x - box.minX) / box.width;
    const fractionY = box === null ? 0.5 - port.y / 2 : (port.y - box.minY) / box.height;
    const offsetX = fractionX - 0.5;
    const offsetY = 0.5 - fractionY;
    const horizontal = Math.abs(offsetX) >= Math.abs(offsetY);
    return {
      name: label,
      number: Number.isFinite(parsed) ? parsed : index + 1,
      x: port.x,
      y: port.y,
      facing: horizontal ? (offsetX >= 0 ? "right" : "left") : offsetY >= 0 ? "up" : "down",
    } satisfies CanvasPin;
  });
}

/**
 * Pins for a generic IC box: the first half down the left edge, the rest down the right, so a part
 * with two pins reads like a passive and a wider part reads like a chip.
 */
export function boxPins(names: readonly string[], sizeMm = 12): CanvasSymbolPin[] {
  const unique: string[] = [];
  for (const name of names) {
    const trimmed = name.trim();
    if (trimmed !== "" && !unique.includes(trimmed)) unique.push(trimmed);
  }
  const effective = unique.length === 0 ? ["1", "2"] : unique;
  const split = Math.ceil(effective.length / 2);
  const half = sizeMm / 2;
  const spread = (count: number) =>
    count <= 1
      ? [0]
      : Array.from({ length: count }, (_, index) => {
          // Pins fill about 60% of the edge, snapped to the drawing grid so a bend can meet them.
          // An even count puts pins on half steps, so its pitch has to be a double grid unit.
          const raw = (sizeMm * 0.6) / (count - 1);
          const unit = count % 2 === 0 ? CANVAS_GRID_MM * 2 : CANVAS_GRID_MM;
          const step = Math.max(unit, Math.round(raw / unit) * unit);
          return ((count - 1) / 2 - index) * step;
        });
  const left = spread(split);
  const right = spread(effective.length - split);
  return effective.map((name, index) => {
    const leftSide = index < split;
    const sideIndex = leftSide ? index : index - split;
    const parsed = Number.parseInt(name, 10);
    return {
      name,
      number: Number.isFinite(parsed) ? parsed : index + 1,
      x: leftSide ? -half : half,
      y: (leftSide ? left[sideIndex] : right[sideIndex]) ?? 0,
      facing: leftSide ? "left" : "right",
    } satisfies CanvasPin;
  });
}

/** Library symbols matching a free-text query, best matches first. */
export function searchSymbols(
  query: string,
  limit = 24,
): ReadonlyArray<{ readonly name: string; readonly meta: SymbolMeta }> {
  const needle = query.trim().toLowerCase().replaceAll(" ", "_");
  const names = Object.keys(symbols).filter((name) => isKnownSymbol(name));
  if (needle === "") return names.slice(0, limit).map((name) => ({ name, meta: symbolMeta(name) }));
  const scored = names
    .map((name) => {
      const lower = name.toLowerCase();
      const score =
        lower === needle ? 0 : lower.startsWith(needle) ? 1 : lower.includes(needle) ? 2 : -1;
      return { name, score };
    })
    .filter((entry) => entry.score >= 0)
    .sort((left, right) => left.score - right.score || left.name.localeCompare(right.name));
  return scored.slice(0, limit).map(({ name }) => ({ name, meta: symbolMeta(name) }));
}
