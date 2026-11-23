import { pinKey, pinPoint, type DesignPart } from "../sampleCircuit";
import { extractNetlist } from "./netlist";

export type SimWires = ReadonlyArray<readonly [string, string]>;

export interface WireFlow {
  /** Index into the design's wire list. */
  readonly wireIndex: number;
  /** Signed amps: positive flows from the wire's first pin to its second. */
  readonly amps: number;
}

export interface NodeTag {
  readonly net: string;
  readonly volts: number;
  /** Sheet millimetres, +Y up. */
  readonly x: number;
  readonly y: number;
}

interface ElementPin {
  readonly ref: string;
  readonly index: number;
  readonly amps: number;
  readonly partIndex: number;
}

/** An element's positive current runs pin 0 → pin 1, so the net sees it reversed at pin 0. */
const signAtFrom = (index: number): number => (index === 0 ? -1 : 1);
const signAtTo = (index: number): number => (index === 0 ? 1 : -1);

/** Two-terminal parts with a solved current, keyed by pin. */
function elementPins(
  parts: readonly DesignPart[],
  elementCurrents: Record<string, number>,
): Map<string, ElementPin> {
  const pins = new Map<string, ElementPin>();
  parts.forEach((part, partIndex) => {
    const amps = elementCurrents[part.ref];
    if (part.pins.length !== 2 || amps === undefined || !Number.isFinite(amps)) return;
    part.pins.forEach((pin, index) => {
      pins.set(pinKey(part, pin), { ref: part.ref, index, amps, partIndex });
    });
  });
  return pins;
}

function wireAdjacency(wires: SimWires): Map<string, string[]> {
  const adjacent = new Map<string, string[]>();
  const link = (from: string, to: string) => {
    const list = adjacent.get(from);
    if (list) list.push(to);
    else adjacent.set(from, [to]);
  };
  for (const [from, to] of wires) {
    if (from === to) continue;
    link(from, to);
    link(to, from);
  }
  return adjacent;
}

interface BranchHit {
  readonly pin: ElementPin;
  readonly side: "from" | "to";
}

/**
 * Breadth-first from both ends of a branch wire, so the closest element on the same net wins and
 * its side tells which way the current is flowing through this wire.
 */
function nearestElement(
  from: string,
  to: string,
  adjacent: Map<string, string[]>,
  pins: Map<string, ElementPin>,
): BranchHit | null {
  const seen = new Set<string>([from, to]);
  let layer: Array<{ key: string; side: "from" | "to" }> = [
    { key: from, side: "from" },
    { key: to, side: "to" },
  ];
  while (layer.length > 0) {
    const hits = layer.flatMap((node) => {
      const pin = pins.get(node.key);
      return pin === undefined ? [] : [{ pin, side: node.side }];
    });
    if (hits.length > 0) {
      hits.sort((left, right) => {
        if (left.side !== right.side) return left.side === "from" ? -1 : 1;
        return left.pin.partIndex - right.pin.partIndex || left.pin.index - right.pin.index;
      });
      return hits[0]!;
    }
    const next: Array<{ key: string; side: "from" | "to" }> = [];
    for (const node of layer) {
      for (const key of adjacent.get(node.key) ?? []) {
        if (seen.has(key)) continue;
        seen.add(key);
        next.push({ key, side: node.side });
      }
    }
    layer = next;
  }
  return null;
}

export function flowsForWires(
  parts: readonly DesignPart[],
  wires: SimWires,
  elementCurrents: Record<string, number>,
): WireFlow[] {
  const pins = elementPins(parts, elementCurrents);
  const adjacent = pins.size === 0 ? null : wireAdjacency(wires);
  const flows: WireFlow[] = [];

  wires.forEach(([from, to], wireIndex) => {
    if (from === to) return;
    const fromPin = pins.get(from);
    const toPin = pins.get(to);

    let amps: number | null = null;
    if (fromPin && toPin && fromPin.ref === toPin.ref) {
      // A wire across an element's own pins carries that element's current the other way.
      amps = fromPin.amps * signAtFrom(fromPin.index);
    } else if (fromPin) {
      amps = fromPin.amps * signAtFrom(fromPin.index);
    } else if (toPin) {
      amps = toPin.amps * signAtTo(toPin.index);
    } else if (adjacent) {
      const hit = nearestElement(from, to, adjacent, pins);
      if (hit) {
        amps =
          hit.pin.amps *
          (hit.side === "from" ? signAtFrom(hit.pin.index) : signAtTo(hit.pin.index));
      }
    }

    if (amps === null || !Number.isFinite(amps) || amps === 0) return;
    flows.push({ wireIndex, amps });
  });

  return flows;
}

export function tagsForNodes(
  parts: readonly DesignPart[],
  wires: SimWires,
  netVoltages: Record<string, number>,
): NodeTag[] {
  const points = new Map<string, { x: number; y: number }>();
  for (const part of parts) {
    for (const pin of part.pins) points.set(pinKey(part, pin), pinPoint(part, pin));
  }

  const tags: NodeTag[] = [];
  for (const net of extractNetlist(parts, wires).nets) {
    const volts = netVoltages[net.name];
    if (volts === undefined || !Number.isFinite(volts)) continue;
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (const key of net.pinKeys) {
      const point = points.get(key);
      if (point === undefined) continue;
      sumX += point.x;
      sumY += point.y;
      count += 1;
    }
    if (count === 0) continue;
    const centre = { x: sumX / count, y: sumY / count };

    // A tag at the centroid of a two-pin part lands on the symbol. Prefer the middle of a wire that
    // touches the net, which is open sheet, and fall back to the centroid nudged clear.
    let anchor: { x: number; y: number } | null = null;
    let longest = 0;
    for (const [fromKey, toKey] of wires) {
      const onNet = (key: string) => net.pinKeys.includes(key);
      if (!onNet(fromKey) && !onNet(toKey)) continue;
      const a = points.get(fromKey);
      const b = points.get(toKey);
      if (!a || !b) continue;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length <= longest) continue;
      longest = length;
      anchor = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }

    const base = anchor ?? centre;
    tags.push({
      net: net.name,
      volts,
      x: base.x,
      y: base.y + (anchor ? 2 : 6),
    });
  }
  return tags;
}
