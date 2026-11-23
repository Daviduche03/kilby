import type {
  CanvasConnection,
  CanvasDocument,
  CanvasPart,
  CanvasPin,
  CanvasRotation,
} from "@t3tools/contracts";
import { pinFacing, pinKey, pinOffset } from "@t3tools/shared/canvasGeometry";
import { symbolMeta } from "@t3tools/shared/canvasSymbols";

export type CanvasPinRole = "C" | "B" | "E" | "D" | "G" | "S" | "A" | "K";

export interface CanvasReadPin {
  readonly key: string;
  readonly name: string;
  readonly number: number;
  readonly offsetMm: { readonly x: number; readonly y: number };
  readonly facing: CanvasPin["facing"];
  readonly role?: CanvasPinRole;
}

export interface CanvasReadPart {
  readonly ref: string;
  readonly value: string;
  readonly symbol: string;
  readonly x: number;
  readonly y: number;
  readonly rotation?: CanvasRotation;
  readonly sizeMm?: number;
  readonly pins: ReadonlyArray<CanvasReadPin>;
}

export interface CanvasNet {
  readonly name: string;
  readonly voltageTag?: string;
  readonly pins: ReadonlyArray<string>;
}

export interface CanvasReadModel {
  readonly parts: ReadonlyArray<CanvasReadPart>;
  readonly wires: ReadonlyArray<CanvasConnection>;
  readonly nets: ReadonlyArray<CanvasNet>;
}

const round = (value: number): number => {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
};

const BIPOLAR_ROLES: Record<string, CanvasPinRole> = { "1": "C", "2": "B", "3": "E" };
const MOSFET_ROLES: Record<string, CanvasPinRole> = { "1": "D", "2": "S", "3": "G" };
const DIODE_ROLES: Record<string, CanvasPinRole> = { "1": "A", "2": "K" };

/**
 * The library's symbol family decides what its pin numbers mean: npn/pnp label 1 collector,
 * 2 base, 3 emitter; MOSFETs and JFETs label 1 drain, 2 source, 3 gate; two-pin diodes and LEDs
 * label 1 anode, 2 cathode. Families such as darlingtons and IGBTs only number their pins, so
 * they get no alias.
 */
function pinRole(
  symbol: string,
  pinNames: ReadonlyArray<string>,
  name: string,
): CanvasPinRole | undefined {
  if (symbol === "") return undefined;
  const bipolar = /^(npn|pnp)_bipolar_transistor/.test(symbol);
  const mosfet =
    /^(n_channel|p_channel)_[ed]_mosfet_transistor/.test(symbol) ||
    /^(njfet|pjfet)_transistor/.test(symbol);
  if ((bipolar || mosfet) && pinNames.length === 3) {
    return (bipolar ? BIPOLAR_ROLES : MOSFET_ROLES)[name];
  }
  if (/diode|led/.test(symbol) && pinNames.length === 2) return DIODE_ROLES[name];
  return undefined;
}

/** One part as an agent needs it: every pin keyed, placed and named in the part's own frame. */
export function canvasReadPart(part: CanvasPart): CanvasReadPart {
  const pinNames = part.pins.map((pin) => pin.name);
  return {
    ref: part.ref,
    value: part.value,
    symbol: part.symbol,
    x: part.x,
    y: part.y,
    ...(part.rotation === undefined ? {} : { rotation: part.rotation }),
    ...(part.sizeMm === undefined ? {} : { sizeMm: part.sizeMm }),
    pins: part.pins.map((pin, index) => {
      const offset = pinOffset(part, pin);
      const role = pinRole(part.symbol, pinNames, pin.name);
      return {
        key: pinKey(part, pin),
        name: pin.name,
        number: pin.number ?? index + 1,
        offsetMm: { x: round(offset.x), y: round(offset.y) },
        facing: pinFacing(part, pin),
        ...(role === undefined ? {} : { role }),
      };
    }),
  };
}

const refOfPinKey = (key: string): string => {
  const dot = key.indexOf(".");
  return dot <= 0 ? "" : key.slice(0, dot);
};

/** Naming a net needs the part that puts a voltage on it, not just its pins. */
function netFor(document: CanvasDocument, pins: ReadonlyArray<string>): CanvasNet {
  const parts = new Map(document.parts.map((part) => [part.ref, part]));
  let ground = false;
  let power: CanvasPart | undefined;
  for (const key of pins) {
    const part = parts.get(refOfPinKey(key));
    if (part === undefined) continue;
    const prefix = symbolMeta(part.symbol).prefix;
    if (prefix === "GND") ground = true;
    else if (prefix === "VCC" || prefix === "PWR") power ??= part;
  }
  const sorted = [...pins].sort((left, right) => left.localeCompare(right));
  if (ground) return { name: "0", voltageTag: "GND", pins: sorted };
  if (power !== undefined) {
    const tag = power.value.trim() || symbolMeta(power.symbol).prefix;
    return { name: tag, voltageTag: tag, pins: sorted };
  }
  return { name: "", pins: sorted };
}

/** Union-find over the wires, so an agent can read topology without re-deriving it. */
export function canvasNets(document: CanvasDocument): CanvasNet[] {
  const parent = new Map<string, string>();
  const find = (value: string): string => {
    const current = parent.get(value);
    if (current === undefined) {
      parent.set(value, value);
      return value;
    }
    if (current === value) return value;
    const root = find(current);
    parent.set(value, root);
    return root;
  };
  const union = (left: string, right: string) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parent.set(rightRoot, leftRoot);
  };
  for (const wire of document.wires) union(wire.from, wire.to);

  const groups = new Map<string, string[]>();
  for (const pin of parent.keys()) {
    const root = find(pin);
    const group = groups.get(root);
    if (group === undefined) groups.set(root, [pin]);
    else group.push(pin);
  }

  let index = 0;
  const named = [...groups.values()].map((pins) => {
    const net = netFor(document, pins);
    if (net.voltageTag !== undefined) return net;
    index += 1;
    return { ...net, name: `N${index}` };
  });
  // Ground first, then rails, then anonymous nets in the order their first pin was wired.
  const ground = named.filter((net) => net.name === "0");
  const rails = named.filter((net) => net.name !== "0" && net.voltageTag !== undefined);
  const rest = named.filter((net) => net.voltageTag === undefined);
  return [...ground, ...rails, ...rest];
}

export function inspectCanvas(document: CanvasDocument): CanvasReadModel {
  return {
    parts: document.parts.map(canvasReadPart),
    wires: document.wires,
    nets: canvasNets(document),
  };
}
