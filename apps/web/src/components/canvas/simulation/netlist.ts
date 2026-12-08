import { symbols } from "schematic-symbols";

import type { DesignPart } from "../sampleCircuit";
import { symbolMeta } from "../symbolMeta";

/** One electrical node: every pin joined by wires, named the way SPICE will see it. */
export interface SimNet {
  /** The node label handed to SPICE (`"0"` for ground, `"N1"`, `"N2"`, …). */
  id: string;
  name: string;
  isGround: boolean;
  pinKeys: string[];
}

/** A two- or three-terminal part reduced to the handful of models a DC operating point can solve. */
export type SimElementKind = "R" | "C" | "L" | "V" | "I" | "D" | "Q" | "M";

/**
 * Generic device cards written here rather than read from vendor libraries, so every simulated
 * semiconductor has a model that ships with the app and is auditable in one place.
 */
export const DEVICE_MODELS = {
  T3DIODE: { device: "D", parameters: "IS=2.5e-9 N=1.75 RS=0.5" },
  T3LED: { device: "D", parameters: "IS=1e-20 N=1.8 RS=5 EG=2.4" },
  T3NPN: { device: "NPN", parameters: "IS=1e-14 BF=200 VAF=100" },
  T3PNP: { device: "PNP", parameters: "IS=1e-14 BF=200 VAF=100" },
  T3NMOS: { device: "NMOS", parameters: "VTO=2 Kp=0.6m" },
  T3PMOS: { device: "PMOS", parameters: "VTO=-2 Kp=0.6m" },
} as const;

export type DeviceModelName = keyof typeof DEVICE_MODELS;

export interface SimElement {
  kind: SimElementKind;
  ref: string;
  /** Net at the first SPICE pin: source positive, diode anode, collector or drain. */
  a: string;
  /** Net at the second pin: source negative, diode cathode, base or gate. */
  b: string;
  /** Third pin for a transistor: emitter or source. Unset for two-terminal parts. */
  c?: string;
  /** SI value: ohms, farads, henries, volts or amps; 0 for modelled semiconductors. */
  value: number;
  /** Display unit parsed from the value string, or `""` when it was unitless. */
  unit: string;
  /** Model-card name from `DEVICE_MODELS`; unset for passives and sources. */
  model?: DeviceModelName;
}

export interface SimNetlist {
  nets: SimNet[];
  elements: SimElement[];
  warnings: string[];
}

export interface NetlistOptions {
  /** Treat a two-pin VCC/GND header as a supply with this voltage. */
  readonly supplyVoltage?: number | null;
}

export interface SupplyCandidate {
  readonly ref: string;
  readonly positivePin: string;
  readonly negativePin: string;
}

const KIND_BY_PREFIX: Readonly<Record<string, SimElement["kind"]>> = {
  R: "R",
  C: "C",
  L: "L",
  BT: "V",
  V: "V",
  I: "I",
};

const PREFIX_BY_KIND: Readonly<Record<SimElementKind, string>> = {
  R: "Ω",
  C: "F",
  L: "H",
  V: "V",
  I: "A",
  D: "",
  Q: "",
  M: "",
};

type DeviceFamily = "diode" | "led" | "npn" | "pnp" | "nmos" | "pmos";
type PinRole = "A" | "K" | "C" | "B" | "E" | "D" | "G" | "S";

const MODEL_BY_FAMILY: Readonly<Record<DeviceFamily, DeviceModelName>> = {
  diode: "T3DIODE",
  led: "T3LED",
  npn: "T3NPN",
  pnp: "T3PNP",
  nmos: "T3NMOS",
  pmos: "T3PMOS",
};

const KIND_BY_FAMILY: Readonly<Record<DeviceFamily, "D" | "Q" | "M">> = {
  diode: "D",
  led: "D",
  npn: "Q",
  pnp: "Q",
  nmos: "M",
  pmos: "M",
};

/** Roles in the order SPICE wants them on the element line. */
const ROLES_BY_FAMILY: Readonly<Record<DeviceFamily, readonly PinRole[]>> = {
  diode: ["A", "K"],
  led: ["A", "K"],
  npn: ["C", "B", "E"],
  pnp: ["C", "B", "E"],
  nmos: ["D", "G", "S"],
  pmos: ["D", "G", "S"],
};

/** Port order used by `schematic-symbols` when a symbol's labels do not name its pins. */
const PORT_ORDER_BY_FAMILY: Readonly<Record<DeviceFamily, readonly PinRole[]>> = {
  diode: ["A", "K"],
  led: ["A", "K"],
  npn: ["C", "E", "B"],
  pnp: ["C", "E", "B"],
  nmos: ["D", "S", "G"],
  pmos: ["D", "S", "G"],
};

const ROLE_LABELS: Readonly<Record<PinRole, readonly string[]>> = {
  A: ["a", "anode", "pos", "positive", "+"],
  K: ["k", "cathode", "neg", "negative", "-"],
  C: ["c", "collector"],
  B: ["b", "base"],
  E: ["e", "emitter"],
  D: ["d", "drain"],
  G: ["g", "gate"],
  S: ["s", "source"],
};

const ROLE_NAMES: Readonly<Record<PinRole, string>> = {
  A: "anode",
  K: "cathode",
  C: "collector",
  B: "base",
  E: "emitter",
  D: "drain",
  G: "gate",
  S: "source",
};

const MULTIPLIERS: Readonly<Record<string, number>> = {
  k: 1e3,
  M: 1e6,
  m: 1e-3,
  u: 1e-6,
  n: 1e-9,
  p: 1e-12,
};

const UNIT_NAMES: Readonly<Record<string, string>> = {
  ω: "Ω",
  ohm: "Ω",
  ohms: "Ω",
  f: "F",
  h: "H",
  v: "V",
  a: "A",
};

const VALUE_PATTERN = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*(.*)$/i;

/**
 * Reads the human value strings the inspector writes (`"10 kΩ"`, `"4.7 uF"`, `"100k"`) into SI.
 * `M` is mega and `m` is milli even though every other multiplier is case-insensitive, because
 * `1 mF` and `1 MF` are different parts and guessing would be worse than the convention.
 */
export function parseValue(text: string): { value: number; unit: string } | null {
  const trimmed = text.trim();
  const match = VALUE_PATTERN.exec(trimmed);
  if (!match) return null;
  const magnitude = Number(match[1]);
  if (!Number.isFinite(magnitude)) return null;

  let suffix = (match[2] ?? "").replaceAll("µ", "u").replaceAll("μ", "u").trim();
  if (suffix === "") return { value: magnitude, unit: "" };

  let multiplier = 1;
  const lead = suffix.charAt(0);
  const multiplierKey = lead === "M" ? "M" : lead.toLowerCase();
  const factor = MULTIPLIERS[multiplierKey];
  if (factor !== undefined) {
    multiplier = factor;
    suffix = suffix.slice(1);
  }

  const unit = suffix === "" ? "" : UNIT_NAMES[suffix.toLowerCase()];
  if (unit === undefined) return null;
  return { value: magnitude * multiplier, unit };
}

function isGroundSymbol(symbol: string): boolean {
  if (symbol === "") return false;
  const name = symbol.toLowerCase();
  return name === "gnd" || name.startsWith("ground") || symbolMeta(symbol).prefix === "GND";
}

function isGroundPart(part: DesignPart): boolean {
  return part.isGround === true || isGroundSymbol(part.symbol);
}

function elementKind(symbol: string): SimElement["kind"] | null {
  if (symbol === "") return null;
  const name = symbol.toLowerCase();
  if (name.startsWith("voltage_source") || name.startsWith("vsource")) return "V";
  return KIND_BY_PREFIX[symbolMeta(symbol).prefix] ?? null;
}

function describePart(part: DesignPart): string {
  return part.symbol === "" ? `${part.ref} (generic IC)` : `${part.ref} (${part.symbol})`;
}

function deviceFamily(symbol: string): DeviceFamily | null {
  if (symbol === "") return null;
  const name = symbol.toLowerCase();
  if (name.startsWith("npn_")) return "npn";
  if (name.startsWith("pnp_")) return "pnp";
  if (name.startsWith("n_channel_")) return "nmos";
  if (name.startsWith("p_channel_")) return "pmos";

  const meta = symbolMeta(symbol);
  if (meta.kind !== "Semiconductor" || meta.prefix !== "D") return null;
  return name.startsWith("led") || name.startsWith("icled") ? "led" : "diode";
}

/** Every label the library gives the port that a drawn pin came from. */
function labelsForPin(part: DesignPart, index: number): Set<string> {
  const pin = part.pins[index]!;
  const labels = new Set([pin.name.trim().toLowerCase()]);
  const ports = symbols[part.symbol as keyof typeof symbols]?.ports ?? [];
  const matched = ports.find((port) =>
    port.labels.some((label) => label.trim().toLowerCase() === pin.name.trim().toLowerCase()),
  );
  const port = matched ?? ports[index];
  for (const label of port?.labels ?? []) labels.add(label.trim().toLowerCase());
  return labels;
}

interface ResolvedPins {
  /** Index into `part.pins` for each role, or null when the part cannot be mapped. */
  pinByRole: Map<PinRole, number> | null;
  warnings: string[];
}

/**
 * Resolves SPICE pin roles from the symbol's own port labels, falling back to the library's port
 * order only when the labels are ambiguous. A wrong guess here silently swaps collector and
 * emitter, so the fallback always warns.
 */
function resolvePins(part: DesignPart, family: DeviceFamily): ResolvedPins {
  const roles = ROLES_BY_FAMILY[family];
  const matches = new Map<PinRole, number[]>();

  for (let index = 0; index < part.pins.length; index += 1) {
    const labels = labelsForPin(part, index);
    for (const role of roles) {
      if (!ROLE_LABELS[role].some((label) => labels.has(label))) continue;
      const found = matches.get(role) ?? [];
      found.push(index);
      matches.set(role, found);
    }
  }

  const pinByRole = new Map<PinRole, number>();
  for (const role of roles) {
    const found = matches.get(role);
    if (found?.length === 1) pinByRole.set(role, found[0]!);
  }
  if (pinByRole.size === roles.length && new Set(pinByRole.values()).size === roles.length) {
    return { pinByRole, warnings: [] };
  }

  const order = PORT_ORDER_BY_FAMILY[family];
  if (part.pins.length !== order.length) {
    return {
      pinByRole: null,
      warnings: [
        `${describePart(part)} needs ${order.length} pins (${order
          .map((role) => ROLE_NAMES[role])
          .join(", ")}); found ${part.pins.length}; skipped.`,
      ],
    };
  }

  const guessed = new Map<PinRole, number>();
  order.forEach((role, index) => guessed.set(role, index));
  return {
    pinByRole: guessed,
    warnings: [
      `${describePart(part)} pin labels do not name ${roles
        .map((role) => ROLE_NAMES[role])
        .join("/")}; assumed pin order ${order.map((role) => ROLE_NAMES[role]).join("/")}.`,
    ],
  };
}

const SUPPLY_POSITIVE_PIN = /^(vcc|vdd|vin|vbus|vbat|vsupply|supply|v\+|\+)$/i;
const SUPPLY_NEGATIVE_PIN = /^(gnd|ground|vss|v-|-|0v|0)$/i;

/** A two-pin header that names a positive and a negative rail, such as J1 VCC/GND. */
export function findSupplyCandidate(parts: readonly DesignPart[]): SupplyCandidate | null {
  for (const part of parts) {
    if (isGroundSymbol(part.symbol) || part.pins.length !== 2) continue;
    let positivePin: string | null = null;
    let negativePin: string | null = null;
    for (const pin of part.pins) {
      if (positivePin === null && SUPPLY_POSITIVE_PIN.test(pin.name)) positivePin = pin.name;
      if (negativePin === null && SUPPLY_NEGATIVE_PIN.test(pin.name)) negativePin = pin.name;
    }
    if (positivePin !== null && negativePin !== null) {
      return { ref: part.ref, positivePin, negativePin };
    }
  }
  return null;
}

export function hasSimulationSource(parts: readonly DesignPart[]): boolean {
  return parts.some((part) => {
    const kind = elementKind(part.symbol);
    return kind === "V" || kind === "I";
  });
}

/**
 * Turns a drawn schematic into nodes and two-terminal elements. Wires merge pins into nets, a
 * ground symbol pins the reference node to `0`, and every other connected island is reported
 * because SPICE cannot solve a circuit with no reference.
 */
export function extractNetlist(
  parts: readonly DesignPart[],
  wires: ReadonlyArray<readonly [string, string]>,
  options: NetlistOptions = {},
): SimNetlist {
  const warnings: string[] = [];
  const pinKeys: string[] = [];
  const pinIndex = new Map<string, number>();
  const parent: number[] = [];

  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root]!;
    while (parent[index] !== root) {
      const next = parent[index]!;
      parent[index] = root;
      index = next;
    }
    return root;
  };
  const union = (left: number, right: number): number => {
    const a = find(left);
    const b = find(right);
    if (a === b) return a;
    parent[b] = a;
    return a;
  };

  for (const part of parts) {
    for (const pin of part.pins) {
      const key = `${part.ref}.${pin.name}`;
      if (pinIndex.has(key)) continue;
      pinIndex.set(key, pinKeys.length);
      pinKeys.push(key);
      parent.push(pinKeys.length - 1);
    }
  }

  for (const [from, to] of wires) {
    const a = pinIndex.get(from);
    const b = pinIndex.get(to);
    if (a === undefined || b === undefined) {
      warnings.push(`Ignored wire ${from}–${to}: one end is not a pin on this canvas.`);
      continue;
    }
    union(a, b);
  }

  let groundRoot: number | null = null;
  for (const part of parts) {
    if (!isGroundPart(part)) continue;
    for (const pin of part.pins) {
      const index = pinIndex.get(`${part.ref}.${pin.name}`);
      if (index === undefined) continue;
      const root = find(index);
      groundRoot = groundRoot === null ? root : union(groundRoot, root);
    }
  }

  const pinCountByRoot = new Map<number, number>();
  for (let index = 0; index < pinKeys.length; index += 1) {
    const root = find(index);
    pinCountByRoot.set(root, (pinCountByRoot.get(root) ?? 0) + 1);
  }

  // A sheet often draws the supply inlet as a bare header. Reference the deck to its return pin
  // when that pin is unconnected; otherwise the source would have nowhere to push current.
  const supplyVoltage = options.supplyVoltage ?? null;
  let supplyCandidate: SupplyCandidate | null = null;
  if (supplyVoltage !== null && supplyVoltage > 0 && !hasSimulationSource(parts)) {
    const candidate = findSupplyCandidate(parts);
    const positive =
      candidate === null ? undefined : pinIndex.get(`${candidate.ref}.${candidate.positivePin}`);
    const negative =
      candidate === null ? undefined : pinIndex.get(`${candidate.ref}.${candidate.negativePin}`);
    if (candidate !== null && positive !== undefined && negative !== undefined) {
      const negativeRoot = find(negative);
      if (groundRoot === null) {
        groundRoot = negativeRoot;
        supplyCandidate = candidate;
      } else if (find(groundRoot) === negativeRoot) {
        supplyCandidate = candidate;
      } else if (pinCountByRoot.get(negativeRoot) === 1) {
        groundRoot = union(groundRoot, negativeRoot);
        supplyCandidate = candidate;
        warnings.push(
          `${candidate.ref}.${candidate.negativePin} is not wired to ground; using it as the 0 V supply return.`,
        );
      }
    }
  }

  const names = new Map<number, string>();
  let nextName = 1;
  const nameOf = (root: number): string => {
    if (root === groundRoot) return "0";
    const existing = names.get(root);
    if (existing !== undefined) return existing;
    const name = `N${nextName}`;
    nextName += 1;
    names.set(root, name);
    return name;
  };

  const nets: SimNet[] = [];
  const netByRoot = new Map<number, SimNet>();
  for (let index = 0; index < pinKeys.length; index += 1) {
    const root = find(index);
    let net = netByRoot.get(root);
    if (!net) {
      const name = nameOf(root);
      net = { id: name, name, isGround: root === groundRoot, pinKeys: [] };
      netByRoot.set(root, net);
      nets.push(net);
    }
    net.pinKeys.push(pinKeys[index]!);
  }

  const netNameOfPin = (key: string): string | null => {
    const index = pinIndex.get(key);
    if (index === undefined) return null;
    return nameOf(find(index));
  };

  const elements: SimElement[] = [];
  for (const part of parts) {
    if (isGroundPart(part) || part.isPower === true || symbolMeta(part.symbol).isAnnotation) {
      continue;
    }

    const family = deviceFamily(part.symbol);
    if (family !== null) {
      const resolved = resolvePins(part, family);
      warnings.push(...resolved.warnings);
      if (resolved.pinByRole === null) continue;

      const nets = ROLES_BY_FAMILY[family].map((role) => {
        const index = resolved.pinByRole!.get(role)!;
        return netNameOfPin(`${part.ref}.${part.pins[index]!.name}`);
      });
      if (nets.some((net) => net === null)) continue;

      elements.push({
        kind: KIND_BY_FAMILY[family],
        ref: part.ref,
        a: nets[0]!,
        b: nets[1]!,
        ...(nets.length > 2 ? { c: nets[2]! } : {}),
        value: 0,
        unit: "",
        model: MODEL_BY_FAMILY[family],
      });
      continue;
    }

    const kind = elementKind(part.symbol);
    if (kind === null) {
      warnings.push(`${describePart(part)} has no DC model yet; skipped.`);
      continue;
    }
    if (part.pins.length !== 2) {
      const count = part.pins.length;
      warnings.push(
        `${describePart(part)} has ${count} pin${count === 1 ? "" : "s"}; only two-terminal parts are simulated.`,
      );
      continue;
    }

    const parsed = parseValue(part.value);
    if (parsed === null) {
      warnings.push(
        `${part.ref} value "${part.value}" is not a number; expected something like "10 kΩ".`,
      );
      continue;
    }
    if ((kind === "R" || kind === "C" || kind === "L") && parsed.value <= 0) {
      warnings.push(`${part.ref} value "${part.value}" must be greater than zero; skipped.`);
      continue;
    }

    const a = netNameOfPin(`${part.ref}.${part.pins[0]!.name}`);
    const b = netNameOfPin(`${part.ref}.${part.pins[1]!.name}`);
    if (a === null || b === null) continue;

    elements.push({
      kind,
      ref: part.ref,
      a,
      b,
      value: parsed.value,
      unit: parsed.unit === "" ? PREFIX_BY_KIND[kind] : parsed.unit,
    });
  }

  if (supplyCandidate !== null && supplyVoltage !== null) {
    const positive = netNameOfPin(`${supplyCandidate.ref}.${supplyCandidate.positivePin}`);
    const negative = netNameOfPin(`${supplyCandidate.ref}.${supplyCandidate.negativePin}`);
    if (positive !== null && positive !== "0" && negative === "0") {
      elements.push({
        kind: "V",
        ref: "VSUPPLY",
        a: positive,
        b: "0",
        value: supplyVoltage,
        unit: "V",
      });
    }
  }

  if (groundRoot === null) {
    warnings.push("No ground symbol: the operating point needs a 0 V reference.");
  } else {
    warnings.push(...floatingIslands(nets, elements));
  }

  return { nets, elements, warnings };
}

function elementNets(element: SimElement): string[] {
  return element.c === undefined ? [element.a, element.b] : [element.a, element.b, element.c];
}

/** Connected islands that carry elements but reach no ground, reported by their part refs. */
function floatingIslands(nets: readonly SimNet[], elements: readonly SimElement[]): string[] {
  const netIndex = new Map<string, number>();
  nets.forEach((net, index) => netIndex.set(net.name, index));
  const parent = nets.map((_, index) => index);
  const find = (index: number): number => {
    let root = index;
    while (parent[root] !== root) root = parent[root]!;
    while (parent[index] !== root) {
      const next = parent[index]!;
      parent[index] = root;
      index = next;
    }
    return root;
  };

  for (const element of elements) {
    const pins = elementNets(element);
    for (const net of pins.slice(1)) {
      const a = netIndex.get(pins[0]!);
      const b = netIndex.get(net);
      if (a === undefined || b === undefined) continue;
      const rootA = find(a);
      const rootB = find(b);
      if (rootA !== rootB) parent[rootB] = rootA;
    }
  }

  const grounded = new Set<number>();
  for (const net of nets) {
    if (net.isGround) grounded.add(find(netIndex.get(net.name)!));
  }

  const refsByIsland = new Map<number, string[]>();
  for (const element of elements) {
    const index = netIndex.get(element.a);
    if (index === undefined) continue;
    const root = find(index);
    const refs = refsByIsland.get(root) ?? [];
    if (!refs.includes(element.ref)) refs.push(element.ref);
    refsByIsland.set(root, refs);
  }

  const warnings: string[] = [];
  for (const [root, refs] of refsByIsland) {
    if (grounded.has(root)) continue;
    warnings.push(
      `${refs.join(", ")} ${refs.length === 1 ? "has" : "have"} no path to ground; SPICE will not solve it.`,
    );
  }
  return warnings;
}
