/** Orthogonal wire routing for the schematic, in screen pixels. */

export interface RoutePoint {
  readonly x: number;
  readonly y: number;
}

export interface UniqueRouteSegment {
  readonly from: RoutePoint;
  readonly to: RoutePoint;
  readonly routes: ReadonlyArray<number>;
}

/** Splits coincident wire geometry at joins and returns each visible segment once. */
export function uniqueRouteSegments(
  routes: ReadonlyArray<ReadonlyArray<RoutePoint>>,
): UniqueRouteSegment[] {
  const source = routes.flatMap((route, routeIndex) =>
    segments(route).map((segment) => ({ ...segment, routeIndex })),
  );
  const output = new Map<string, { from: RoutePoint; to: RoutePoint; routes: Set<number> }>();
  const keyOf = (from: RoutePoint, to: RoutePoint) => {
    const a = `${Math.round(from.x * 10) / 10},${Math.round(from.y * 10) / 10}`;
    const b = `${Math.round(to.x * 10) / 10},${Math.round(to.y * 10) / 10}`;
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  };
  for (const segment of source) {
    const horizontal = same(segment.from.y, segment.to.y);
    const low = horizontal
      ? Math.min(segment.from.x, segment.to.x)
      : Math.min(segment.from.y, segment.to.y);
    const high = horizontal
      ? Math.max(segment.from.x, segment.to.x)
      : Math.max(segment.from.y, segment.to.y);
    const fixed = horizontal ? segment.from.y : segment.from.x;
    const cuts = [low, high];
    for (const other of source) {
      const otherHorizontal = same(other.from.y, other.to.y);
      if (horizontal === otherHorizontal) {
        const otherFixed = horizontal ? other.from.y : other.from.x;
        if (!same(fixed, otherFixed, 0.5)) continue;
        const a = horizontal
          ? Math.min(other.from.x, other.to.x)
          : Math.min(other.from.y, other.to.y);
        const b = horizontal
          ? Math.max(other.from.x, other.to.x)
          : Math.max(other.from.y, other.to.y);
        if (a > low && a < high) cuts.push(a);
        if (b > low && b < high) cuts.push(b);
      } else {
        const h = horizontal ? segment : other;
        const v = horizontal ? other : segment;
        const x = v.from.x;
        const y = h.from.y;
        if (
          x > Math.min(h.from.x, h.to.x) &&
          x < Math.max(h.from.x, h.to.x) &&
          y > Math.min(v.from.y, v.to.y) &&
          y < Math.max(v.from.y, v.to.y)
        ) {
          cuts.push(horizontal ? x : y);
        }
      }
    }
    const ordered = [...new Set(cuts)].sort((a, b) => a - b);
    for (let index = 1; index < ordered.length; index += 1) {
      const a = ordered[index - 1]!;
      const b = ordered[index]!;
      if (b - a < 0.1) continue;
      const from = horizontal ? { x: a, y: fixed } : { x: fixed, y: a };
      const to = horizontal ? { x: b, y: fixed } : { x: fixed, y: b };
      const key = keyOf(from, to);
      const existing = output.get(key);
      if (existing) existing.routes.add(segment.routeIndex);
      else output.set(key, { from, to, routes: new Set([segment.routeIndex]) });
    }
  }
  return [...output.values()].map((segment) => ({
    ...segment,
    routes: [...segment.routes],
  }));
}

export interface RoutePin extends RoutePoint {
  readonly facing: "left" | "right" | "up" | "down";
}

export interface RouteBox {
  readonly ref: string;
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface VisualNetEdge {
  readonly from: string;
  readonly to: string;
  readonly component: string;
  /** Source wire index, used to preserve selection semantics where an original edge exists. */
  readonly source: number;
  /** Every original edge in this net, used to animate the visually simplified tree together. */
  readonly sources: ReadonlyArray<number>;
}

export interface VisualNetGroup {
  readonly pins: ReadonlyArray<string>;
  readonly sources: ReadonlyArray<number>;
}

export function visualNetGroups(wires: ReadonlyArray<readonly [string, string]>): VisualNetGroup[] {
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
  for (const [from, to] of wires) union(from, to);

  const groups = new Map<string, string[]>();
  for (const pin of parent.keys()) {
    const root = find(pin);
    const group = groups.get(root);
    if (group) group.push(pin);
    else groups.set(root, [pin]);
  }
  const sources = new Map<string, number[]>();
  for (let index = 0; index < wires.length; index += 1) {
    const root = find(wires[index]![0]);
    const group = sources.get(root);
    if (group) group.push(index);
    else sources.set(root, [index]);
  }
  return [...groups.entries()].map(([root, pins]) => ({
    pins: pins.sort((left, right) => left.localeCompare(right)),
    sources: sources.get(root) ?? [],
  }));
}

/**
 * Pairwise MCP connections describe electrical connectivity, not necessarily the schematic
 * topology. Reduce each connected net to a short Manhattan spanning tree before routing, rather
 * than drawing every agent edge separately to a shared VCC/GND pin.
 */
export function visualNetTree(
  wires: ReadonlyArray<readonly [string, string]>,
  pointFor: (pin: string) => RoutePoint | null,
): VisualNetEdge[] {
  const sourceByPair = new Map<string, number>();
  for (let index = 0; index < wires.length; index += 1) {
    const [from, to] = wires[index]!;
    const key = [from, to].sort().join("|");
    if (!sourceByPair.has(key)) sourceByPair.set(key, index);
  }

  const result: VisualNetEdge[] = [];
  for (const group of visualNetGroups(wires)) {
    const { pins, sources } = group;
    if (pins.length < 2) continue;
    const connected = new Set<string>([pins[0]!]);
    while (connected.size < pins.length) {
      let best:
        | { readonly from: string; readonly to: string; readonly distance: number }
        | undefined;
      for (const from of connected) {
        const a = pointFor(from);
        if (a === null) continue;
        for (const to of pins) {
          if (connected.has(to)) continue;
          const b = pointFor(to);
          if (b === null) continue;
          const distance = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
          if (
            best === undefined ||
            distance < best.distance ||
            (distance === best.distance &&
              `${from}|${to}`.localeCompare(`${best.from}|${best.to}`) < 0)
          ) {
            best = { from, to, distance };
          }
        }
      }
      if (best === undefined) break;
      connected.add(best.to);
      const key = [best.from, best.to].sort().join("|");
      result.push({
        ...best,
        component: pins[0]!,
        source: sourceByPair.get(key) ?? sources[0] ?? -1,
        sources,
      });
    }
  }
  return result;
}

export interface RouteWireInput {
  readonly from: RoutePin;
  readonly fromRef: string;
  readonly to: RoutePin;
  readonly toRef: string;
  readonly obstacles: ReadonlyArray<RouteBox>;
  /** Wires already routed; parallel wires on the same line are pushed apart. */
  readonly existing?: ReadonlyArray<ReadonlyArray<RoutePoint>>;
  readonly existingNetIds?: ReadonlyArray<string>;
  readonly netId?: string;
  readonly stub?: number;
  /** A shared pin starts at a trunk point, so it needs no second stub of its own. */
  readonly fromStub?: number;
  readonly toStub?: number;
  readonly clearance?: number;
}

const DEFAULT_STUB = 6;
const DEFAULT_CLEARANCE = 5;
const BEND_COST = 30;
const OVERLAP_COST = 500;
const CROSSING_COST = 10_000;

const facingVector = (facing: RoutePin["facing"]): RoutePoint =>
  facing === "left"
    ? { x: -1, y: 0 }
    : facing === "right"
      ? { x: 1, y: 0 }
      : facing === "up"
        ? { x: 0, y: -1 }
        : { x: 0, y: 1 };

const offset = (point: RoutePoint, direction: RoutePoint, distance: number): RoutePoint => ({
  x: point.x + direction.x * distance,
  y: point.y + direction.y * distance,
});

const same = (left: number, right: number, tolerance = 1.5): boolean =>
  Math.abs(left - right) <= tolerance;
/** Simplification must only drop a true right-angle corner; a 1.5px merge makes a diagonal. */
const collinear = (left: number, right: number): boolean => Math.abs(left - right) < 0.01;

const segments = (points: ReadonlyArray<RoutePoint>) => {
  const result: Array<{ from: RoutePoint; to: RoutePoint }> = [];
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]!;
    const to = points[index]!;
    if (collinear(from.x, to.x) && collinear(from.y, to.y)) continue;
    result.push({ from, to });
  }
  return result;
};

/** Drops duplicate and collinear points while keeping every corner and both ends. */
export function simplifyRoute(points: ReadonlyArray<RoutePoint>): RoutePoint[] {
  const deduped: RoutePoint[] = [];
  for (const point of points) {
    const previous = deduped.at(-1);
    if (previous !== undefined && collinear(previous.x, point.x) && collinear(previous.y, point.y))
      continue;
    deduped.push({ x: point.x, y: point.y });
  }
  return deduped.filter((point, index) => {
    if (index === 0 || index === deduped.length - 1) return true;
    const previous = deduped[index - 1]!;
    const next = deduped[index + 1]!;
    return !(
      (collinear(previous.x, point.x) && collinear(point.x, next.x)) ||
      (collinear(previous.y, point.y) && collinear(point.y, next.y))
    );
  });
}

export const routeToPoints = (points: ReadonlyArray<RoutePoint>): string =>
  points.map((point) => `${point.x},${point.y}`).join(" ");

export const routeMidpoint = (points: ReadonlyArray<RoutePoint>): RoutePoint => {
  if (points.length === 0) return { x: 0, y: 0 };
  const middle = points[Math.floor(points.length / 2)]!;
  return { x: middle.x, y: middle.y };
};

const expand = (box: RouteBox, clearance: number): RouteBox => ({
  ref: box.ref,
  left: box.left - clearance,
  right: box.right + clearance,
  top: box.top - clearance,
  bottom: box.bottom + clearance,
});

/** Length of an axis-aligned segment inside a box. */
const insideLength = (segment: { from: RoutePoint; to: RoutePoint }, box: RouteBox): number => {
  const horizontal = same(segment.from.y, segment.to.y);
  if (horizontal) {
    if (segment.from.y <= box.top || segment.from.y >= box.bottom) return 0;
    const low = Math.min(segment.from.x, segment.to.x);
    const high = Math.max(segment.from.x, segment.to.x);
    return Math.max(0, Math.min(high, box.right) - Math.max(low, box.left));
  }
  if (segment.from.x <= box.left || segment.from.x >= box.right) return 0;
  const low = Math.min(segment.from.y, segment.to.y);
  const high = Math.max(segment.from.y, segment.to.y);
  return Math.max(0, Math.min(high, box.bottom) - Math.max(low, box.top));
};

/** Length two collinear segments share, so wires prefer separate channels. */
const sharedLength = (
  left: { from: RoutePoint; to: RoutePoint },
  right: { from: RoutePoint; to: RoutePoint },
): number => {
  const leftHorizontal = same(left.from.y, left.to.y);
  const rightHorizontal = same(right.from.y, right.to.y);
  if (leftHorizontal !== rightHorizontal) return 0;
  if (leftHorizontal) {
    if (!same(left.from.y, right.from.y, 2)) return 0;
    const low = Math.max(Math.min(left.from.x, left.to.x), Math.min(right.from.x, right.to.x));
    const high = Math.min(Math.max(left.from.x, left.to.x), Math.max(right.from.x, right.to.x));
    return Math.max(0, high - low);
  }
  if (!same(left.from.x, right.from.x, 2)) return 0;
  const low = Math.max(Math.min(left.from.y, left.to.y), Math.min(right.from.y, right.to.y));
  const high = Math.min(Math.max(left.from.y, left.to.y), Math.max(right.from.y, right.to.y));
  return Math.max(0, high - low);
};

const segmentLength = (segment: { from: RoutePoint; to: RoutePoint }) =>
  Math.abs(segment.to.x - segment.from.x) + Math.abs(segment.to.y - segment.from.y);

const intersectsWithoutSharedEndpoint = (
  segment: { from: RoutePoint; to: RoutePoint },
  other: { from: RoutePoint; to: RoutePoint },
  allowBranch: boolean,
): boolean => {
  const segmentHorizontal = same(segment.from.y, segment.to.y);
  const otherHorizontal = same(other.from.y, other.to.y);
  if (segmentHorizontal === otherHorizontal) return false;
  const horizontal = segmentHorizontal ? segment : other;
  const vertical = segmentHorizontal ? other : segment;
  const x = vertical.from.x;
  const y = horizontal.from.y;
  const meets =
    x >= Math.min(horizontal.from.x, horizontal.to.x) - 0.5 &&
    x <= Math.max(horizontal.from.x, horizontal.to.x) + 0.5 &&
    y >= Math.min(vertical.from.y, vertical.to.y) - 0.5 &&
    y <= Math.max(vertical.from.y, vertical.to.y) + 0.5;
  if (!meets) return false;

  // A proper branch joins at endpoints of both wires. An endpoint landing in the middle of
  // another wire is a T-crossing; without an explicit junction, it reads as a crossing.
  const atEndpoint = (point: RoutePoint, end: RoutePoint) =>
    same(point.x, end.x, 0.5) && same(point.y, end.y, 0.5);
  const point = { x, y };
  const sharedEndpoint =
    (atEndpoint(point, horizontal.from) || atEndpoint(point, horizontal.to)) &&
    (atEndpoint(point, vertical.from) || atEndpoint(point, vertical.to));
  if (
    allowBranch &&
    (atEndpoint(point, horizontal.from) ||
      atEndpoint(point, horizontal.to) ||
      atEndpoint(point, vertical.from) ||
      atEndpoint(point, vertical.to))
  )
    return false;
  return !sharedEndpoint;
};

const bendCount = (route: ReadonlyArray<{ from: RoutePoint; to: RoutePoint }>): number => {
  let bends = 0;
  for (let index = 1; index < route.length; index += 1) {
    const previous = route[index - 1]!;
    const current = route[index]!;
    const previousHorizontal = same(previous.from.y, previous.to.y);
    const currentHorizontal = same(current.from.y, current.to.y);
    if (previousHorizontal !== currentHorizontal) bends += 1;
  }
  return bends;
};

interface ScoredRoute {
  readonly points: ReadonlyArray<RoutePoint>;
  readonly collision: number;
  readonly overlap: number;
  readonly crossings: number;
  readonly score: number;
}

const scoreRoute = (
  points: ReadonlyArray<RoutePoint>,
  input: RouteWireInput,
  boxes: ReadonlyArray<RouteBox>,
  existingSegments: ReadonlyArray<{ from: RoutePoint; to: RoutePoint; netId?: string | undefined }>,
): ScoredRoute => {
  const route = segments(points);
  const stub = input.stub ?? DEFAULT_STUB;
  const fromStubLength = input.fromStub ?? stub;
  const toStubLength = input.toStub ?? stub;
  // A pin can sit inside the symbol's viewBox, so the lead leaving it belongs to that part even
  // after the route turns. Any segment incident to the stub is that lead, not a crossing.
  const fromStubPoint = offset(input.from, facingVector(input.from.facing), fromStubLength);
  const toStubPoint = offset(input.to, facingVector(input.to.facing), toStubLength);
  const touches = (segment: { from: RoutePoint; to: RoutePoint }, point: RoutePoint) =>
    (same(segment.from.x, point.x, 0.5) && same(segment.from.y, point.y, 0.5)) ||
    (same(segment.to.x, point.x, 0.5) && same(segment.to.y, point.y, 0.5));
  let collision = 0;
  let length = 0;
  let overlap = 0;
  let crossings = 0;
  for (let index = 0; index < route.length; index += 1) {
    const segment = route[index]!;
    length += segmentLength(segment);
    for (const box of boxes) {
      // Every other part stays a full obstacle, clearance included.
      const ownLead =
        (fromStubLength > 0 && box.ref === input.fromRef && touches(segment, fromStubPoint)) ||
        (toStubLength > 0 && box.ref === input.toRef && touches(segment, toStubPoint));
      if (ownLead) continue;
      collision += insideLength(segment, expand(box, input.clearance ?? DEFAULT_CLEARANCE));
    }
    for (const other of existingSegments) {
      overlap += sharedLength(segment, other);
      if (
        intersectsWithoutSharedEndpoint(
          segment,
          other,
          input.netId !== undefined && other.netId === input.netId,
        )
      ) {
        crossings += 1;
      }
    }
  }
  return {
    points: simplifyRoute(points),
    collision,
    overlap,
    crossings,
    score:
      length + bendCount(route) * BEND_COST + overlap * OVERLAP_COST + crossings * CROSSING_COST,
  };
};

/**
 * Routes one wire with a short outward stub at each pin, then picks the lowest-cost orthogonal
 * path that avoids part bodies and steers clear of the wires already drawn.
 */
export function routeWire(input: RouteWireInput): RoutePoint[] {
  const stub = input.stub ?? DEFAULT_STUB;
  const fromStubLength = input.fromStub ?? stub;
  const toStubLength = input.toStub ?? stub;
  const start = input.from;
  const end = input.to;
  const startStub = offset(start, facingVector(input.from.facing), fromStubLength);
  const endStub = offset(end, facingVector(input.to.facing), toStubLength);
  const startDirection = facingVector(input.from.facing);
  const endDirection = facingVector(input.to.facing);

  const candidates: RoutePoint[][] = [];
  const heads = (origin: RoutePoint, direction: RoutePoint, target: RoutePoint) => {
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const length = Math.abs(dx) + Math.abs(dy);
    if (length === 0) return false;
    return (dx * direction.x + dy * direction.y) / length >= 0;
  };
  if (
    (same(startStub.x, endStub.x) || same(startStub.y, endStub.y)) &&
    heads(start, startDirection, end) &&
    heads(end, endDirection, start)
  ) {
    candidates.push([start, startStub, endStub, end]);
  }

  const horizontalFirst: RoutePoint[] = [
    start,
    startStub,
    { x: endStub.x, y: startStub.y },
    endStub,
    end,
  ];
  const verticalFirst: RoutePoint[] = [
    start,
    startStub,
    { x: startStub.x, y: endStub.y },
    endStub,
    end,
  ];
  candidates.push(horizontalFirst, verticalFirst);

  const xs = new Set<number>([(startStub.x + endStub.x) / 2, startStub.x, endStub.x]);
  const ys = new Set<number>([(startStub.y + endStub.y) / 2, startStub.y, endStub.y]);
  const clearance = input.clearance ?? DEFAULT_CLEARANCE;
  for (const box of input.obstacles) {
    xs.add(box.left - clearance - 2);
    xs.add(box.right + clearance + 2);
    ys.add(box.top - clearance - 2);
    ys.add(box.bottom + clearance + 2);
  }
  const outer = Math.max(stub, fromStubLength, toStubLength);
  xs.add(Math.min(startStub.x, endStub.x) - outer);
  xs.add(Math.max(startStub.x, endStub.x) + outer);
  ys.add(Math.min(startStub.y, endStub.y) - outer);
  ys.add(Math.max(startStub.y, endStub.y) + outer);

  const nearestChannels = (channels: Set<number>, centre: number) =>
    [...channels]
      .sort((left, right) => Math.abs(left - centre) - Math.abs(right - centre))
      .slice(0, 8);
  const xChannels = nearestChannels(xs, (startStub.x + endStub.x) / 2);
  const yChannels = nearestChannels(ys, (startStub.y + endStub.y) / 2);
  for (const x of xChannels) {
    candidates.push([start, startStub, { x, y: startStub.y }, { x, y: endStub.y }, endStub, end]);
  }
  for (const y of yChannels) {
    candidates.push([start, startStub, { x: startStub.x, y }, { x: endStub.x, y }, endStub, end]);
  }

  const existing = input.existing ?? [];
  const existingSegments = existing.flatMap((route, index) =>
    segments(route).map((segment) => ({
      ...segment,
      netId: input.existingNetIds?.[index],
    })),
  );
  const score = (route: RoutePoint[]) =>
    scoreRoute(route, input, input.obstacles, existingSegments);
  const pick = (scored: ReadonlyArray<ScoredRoute>) => {
    const clean = scored.filter((candidate) => candidate.collision <= 0.5);
    return [...(clean.length > 0 ? clean : scored)].sort(
      (left, right) => left.score - right.score,
    )[0];
  };

  const simple = candidates.map(score);
  const simpleBest = pick(simple);
  if (
    simpleBest !== undefined &&
    simpleBest.collision <= 0.5 &&
    simpleBest.overlap <= 0.5 &&
    simpleBest.crossings === 0
  ) {
    return simpleBest.points.length > 0 ? [...simpleBest.points] : [start, startStub, endStub, end];
  }

  // A crowded corner can block every one-channel route. Try two-channel detours through a grid of
  // every part edge; only the wires that need it pay for this larger search.
  const combined: RoutePoint[][] = [];
  for (const x of xChannels) {
    for (const y of yChannels) {
      combined.push([
        start,
        startStub,
        { x, y: startStub.y },
        { x, y },
        { x: endStub.x, y },
        endStub,
        end,
      ]);
      combined.push([
        start,
        startStub,
        { x: startStub.x, y },
        { x, y },
        { x, y: endStub.y },
        endStub,
        end,
      ]);
    }
  }
  let best = pick([...simple, ...combined.map(score)]);
  if (best !== undefined && (best.collision > 0.5 || best.overlap > 0.5 || best.crossings > 0)) {
    const maze = gridRoute(input, startStub, endStub);
    if (maze !== null && maze.length > 0) {
      const first = maze[0]!;
      const last = maze[maze.length - 1]!;
      const mazePoints = simplifyRoute([
        start,
        startStub,
        { x: first.x, y: startStub.y },
        ...maze,
        { x: endStub.x, y: last.y },
        endStub,
        end,
      ]);
      const scoredMaze = scoreRoute(mazePoints, input, input.obstacles, existingSegments);
      if (
        scoredMaze.collision <= 1 &&
        (best.collision > 1 ||
          scoredMaze.collision < best.collision - 0.1 ||
          scoredMaze.score < best.score)
      ) {
        best = scoredMaze;
      }
    }
  }
  return best?.points.length ? [...best.points] : [start, startStub, endStub, end];
}

const GRID_STEP = 8;
const GRID_MARGIN = 24;
const GRID_BEND_COST = 5;
const GRID_OVERLAP_COST = 1_000;

interface GridNode {
  readonly key: number;
  readonly estimate: number;
}

class MinHeap {
  private readonly nodes: GridNode[] = [];

  get size(): number {
    return this.nodes.length;
  }

  push(node: GridNode): void {
    this.nodes.push(node);
    let index = this.nodes.length - 1;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (this.nodes[parent]!.estimate <= node.estimate) break;
      this.nodes[index] = this.nodes[parent]!;
      index = parent;
    }
    this.nodes[index] = node;
  }

  pop(): GridNode | undefined {
    const first = this.nodes[0];
    const last = this.nodes.pop();
    if (first === undefined || last === undefined || this.nodes.length === 0) return first;
    let index = 0;
    while (true) {
      const left = index * 2 + 1;
      const right = left + 1;
      if (left >= this.nodes.length) break;
      const child =
        right < this.nodes.length && this.nodes[right]!.estimate < this.nodes[left]!.estimate
          ? right
          : left;
      if (this.nodes[child]!.estimate >= last.estimate) break;
      this.nodes[index] = this.nodes[child]!;
      index = child;
    }
    this.nodes[index] = last;
    return first;
  }
}

/** Last-resort maze search for a crowded corner where every two-channel detour hits a part. */
function gridRoute(
  input: RouteWireInput,
  startStub: RoutePoint,
  endStub: RoutePoint,
): RoutePoint[] | null {
  const clearance = input.clearance ?? DEFAULT_CLEARANCE;
  const xs = [startStub.x, endStub.x];
  const ys = [startStub.y, endStub.y];
  for (const box of input.obstacles) {
    xs.push(box.left - clearance, box.right + clearance);
    ys.push(box.top - clearance, box.bottom + clearance);
  }
  const minX = Math.min(...xs) - GRID_MARGIN;
  const maxX = Math.max(...xs) + GRID_MARGIN;
  const minY = Math.min(...ys) - GRID_MARGIN;
  const maxY = Math.max(...ys) + GRID_MARGIN;
  const cols = Math.max(2, Math.ceil((maxX - minX) / GRID_STEP) + 1);
  const rows = Math.max(2, Math.ceil((maxY - minY) / GRID_STEP) + 1);
  const cellX = (x: number) => Math.max(0, Math.min(cols - 1, Math.round((x - minX) / GRID_STEP)));
  const cellY = (y: number) => Math.max(0, Math.min(rows - 1, Math.round((y - minY) / GRID_STEP)));
  const worldX = (gx: number) => minX + gx * GRID_STEP;
  const worldY = (gy: number) => minY + gy * GRID_STEP;
  const cellIndex = (gx: number, gy: number) => gy * cols + gx;

  const blocked = new Uint8Array(cols * rows);
  for (const box of input.obstacles) {
    const left = cellX(box.left - clearance);
    const right = cellX(box.right + clearance);
    const top = cellY(box.top - clearance);
    const bottom = cellY(box.bottom + clearance);
    for (let gy = top; gy <= bottom; gy += 1) {
      for (let gx = left; gx <= right; gx += 1) blocked[cellIndex(gx, gy)] = 1;
    }
  }

  const occupancy = new Uint8Array(cols * rows);
  for (const route of input.existing ?? []) {
    for (const segment of segments(route)) {
      const steps = Math.ceil(segmentLength(segment) / 2);
      for (let index = 0; index <= steps; index += 1) {
        const x = segment.from.x + ((segment.to.x - segment.from.x) * index) / Math.max(1, steps);
        const y = segment.from.y + ((segment.to.y - segment.from.y) * index) / Math.max(1, steps);
        occupancy[cellIndex(cellX(x), cellY(y))] = 1;
      }
    }
  }

  const startDirection = facingVector(input.from.facing);
  const startX = cellX(startStub.x + startDirection.x * GRID_STEP);
  const startY = cellY(startStub.y + startDirection.y * GRID_STEP);
  const goalX = cellX(endStub.x);
  const goalY = cellY(endStub.y);
  // Continue out of the source pin. Starting the maze at the snapped stub cell can choose the
  // cell behind the actual stub and send the lead straight back through its own component.
  blocked[cellIndex(startX, startY)] = 0;
  blocked[cellIndex(goalX, goalY)] = 0;

  const directions = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  const stateKey = (gx: number, gy: number, direction: number) => (gy * cols + gx) * 4 + direction;
  const costs = new Float64Array(cols * rows * 4).fill(Number.POSITIVE_INFINITY);
  const cameFrom = new Int32Array(cols * rows * 4).fill(-1);
  const heap = new MinHeap();
  const startDirectionIndex = directions.findIndex(
    ([dx, dy]) => dx === startDirection.x && dy === startDirection.y,
  );
  const initialDirection = Math.max(0, startDirectionIndex);
  const initialKey = stateKey(startX, startY, initialDirection);
  costs[initialKey] = 0;
  heap.push({
    key: initialKey,
    estimate: Math.abs(startX - goalX) + Math.abs(startY - goalY),
  });

  let goalKey: number | null = null;
  while (heap.size > 0) {
    const current = heap.pop()!;
    const cell = Math.floor(current.key / 4);
    const direction = current.key % 4;
    const gx = cell % cols;
    const gy = Math.floor(cell / cols);
    const cost = costs[current.key]!;
    if (current.estimate > cost + Math.abs(gx - goalX) + Math.abs(gy - goalY)) continue;
    if (gx === goalX && gy === goalY) {
      goalKey = current.key;
      break;
    }
    for (let next = 0; next < 4; next += 1) {
      const [dx, dy] = directions[next]!;
      const nx = gx + dx;
      const ny = gy + dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const nextCell = cellIndex(nx, ny);
      if (blocked[nextCell] === 1) continue;
      const nextCost =
        cost +
        1 +
        (next === direction ? 0 : GRID_BEND_COST) +
        occupancy[nextCell]! * GRID_OVERLAP_COST;
      const key = stateKey(nx, ny, next);
      if (nextCost >= costs[key]!) continue;
      costs[key] = nextCost;
      cameFrom[key] = current.key;
      heap.push({ key, estimate: nextCost + Math.abs(nx - goalX) + Math.abs(ny - goalY) });
    }
  }
  if (goalKey === null) return null;

  const cells: RoutePoint[] = [];
  for (let key = goalKey; key !== -1; key = cameFrom[key]!) {
    const cell = Math.floor(key / 4);
    cells.push({ x: worldX(cell % cols), y: worldY(Math.floor(cell / cols)) });
  }
  cells.reverse();
  return simplifyRoute(cells);
}
