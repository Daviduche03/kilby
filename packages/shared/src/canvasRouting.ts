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

const lowerBoundFixed = (
  items: ReadonlyArray<{ readonly fixed: number }>,
  target: number,
): number => {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (items[mid]!.fixed < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/** Splits coincident wire geometry at joins and returns each visible segment once. */
export function uniqueRouteSegments(
  routes: ReadonlyArray<ReadonlyArray<RoutePoint>>,
): UniqueRouteSegment[] {
  interface OrientedSegment {
    readonly low: number;
    readonly high: number;
    readonly fixed: number;
    readonly routeIndex: number;
  }
  const horizontals: OrientedSegment[] = [];
  const verticals: OrientedSegment[] = [];
  for (let routeIndex = 0; routeIndex < routes.length; routeIndex += 1) {
    for (const segment of segments(routes[routeIndex]!)) {
      const horizontal = same(segment.from.y, segment.to.y);
      if (horizontal) {
        horizontals.push({
          low: Math.min(segment.from.x, segment.to.x),
          high: Math.max(segment.from.x, segment.to.x),
          fixed: segment.from.y,
          routeIndex,
        });
      } else {
        verticals.push({
          low: Math.min(segment.from.y, segment.to.y),
          high: Math.max(segment.from.y, segment.to.y),
          fixed: segment.from.x,
          routeIndex,
        });
      }
    }
  }
  horizontals.sort((left, right) => left.fixed - right.fixed);
  verticals.sort((left, right) => left.fixed - right.fixed);

  const output = new Map<string, { from: RoutePoint; to: RoutePoint; routes: Set<number> }>();
  const keyOf = (from: RoutePoint, to: RoutePoint) => {
    const a = `${Math.round(from.x * 10) / 10},${Math.round(from.y * 10) / 10}`;
    const b = `${Math.round(to.x * 10) / 10},${Math.round(to.y * 10) / 10}`;
    return a < b ? `${a}|${b}` : `${b}|${a}`;
  };

  const emit = (
    primary: ReadonlyArray<OrientedSegment>,
    perpendicular: ReadonlyArray<OrientedSegment>,
    horizontal: boolean,
  ) => {
    for (let i = 0; i < primary.length; i += 1) {
      const segment = primary[i]!;
      const cuts = [segment.low, segment.high];
      let j = lowerBoundFixed(primary, segment.fixed - 0.500001);
      while (j < primary.length) {
        const other = primary[j]!;
        if (other.fixed > segment.fixed + 0.500001) break;
        if (other.low > segment.low && other.low < segment.high) cuts.push(other.low);
        if (other.high > segment.low && other.high < segment.high) cuts.push(other.high);
        j += 1;
      }
      let k = lowerBoundFixed(perpendicular, segment.low);
      while (k < perpendicular.length) {
        const perp = perpendicular[k]!;
        if (perp.fixed >= segment.high) break;
        if (perp.fixed > segment.low && segment.fixed > perp.low && segment.fixed < perp.high) {
          cuts.push(perp.fixed);
        }
        k += 1;
      }
      const ordered = cuts.length === 2 ? cuts : [...new Set(cuts)].sort((a, b) => a - b);
      for (let index = 1; index < ordered.length; index += 1) {
        const a = ordered[index - 1]!;
        const b = ordered[index]!;
        if (b - a < 0.1) continue;
        const from = horizontal ? { x: a, y: segment.fixed } : { x: segment.fixed, y: a };
        const to = horizontal ? { x: b, y: segment.fixed } : { x: segment.fixed, y: b };
        const key = keyOf(from, to);
        const existing = output.get(key);
        if (existing) existing.routes.add(segment.routeIndex);
        else output.set(key, { from, to, routes: new Set([segment.routeIndex]) });
      }
    }
  };

  emit(horizontals, verticals, true);
  emit(verticals, horizontals, false);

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
export function visualNetTreeFromGroups(
  groups: ReadonlyArray<VisualNetGroup>,
  wires: ReadonlyArray<readonly [string, string]>,
  pointFor: (pin: string) => RoutePoint | null,
): VisualNetEdge[] {
  const sourceByPair = new Map<string, number>();
  for (let index = 0; index < wires.length; index += 1) {
    const [from, to] = wires[index]!;
    const key = from < to ? `${from}|${to}` : `${to}|${from}`;
    if (!sourceByPair.has(key)) sourceByPair.set(key, index);
  }

  const result: VisualNetEdge[] = [];
  for (const group of groups) {
    const { pins, sources } = group;
    const count = pins.length;
    if (count < 2) continue;
    const points = pins.map(pointFor);
    if (points[0] === null || points[0] === undefined) continue;

    const inTree = new Uint8Array(count);
    const bestDist = new Float64Array(count).fill(Number.POSITIVE_INFINITY);
    const bestFrom = new Int32Array(count).fill(-1);
    inTree[0] = 1;
    const p0 = points[0]!;
    for (let j = 1; j < count; j += 1) {
      const pj = points[j];
      if (pj === null || pj === undefined) continue;
      bestDist[j] = Math.abs(p0.x - pj.x) + Math.abs(p0.y - pj.y);
      bestFrom[j] = 0;
    }

    for (let step = 1; step < count; step += 1) {
      let pickIdx = -1;
      let pickDist = Number.POSITIVE_INFINITY;
      let pickPair = "";
      for (let j = 1; j < count; j += 1) {
        if (inTree[j] === 1 || bestFrom[j] === -1) continue;
        const d = bestDist[j]!;
        if (d < pickDist) {
          pickDist = d;
          pickIdx = j;
          pickPair = `${pins[bestFrom[j]!]!}|${pins[j]!}`;
        } else if (d === pickDist) {
          const candidatePair = `${pins[bestFrom[j]!]!}|${pins[j]!}`;
          if (candidatePair.localeCompare(pickPair) < 0) {
            pickIdx = j;
            pickPair = candidatePair;
          }
        }
      }
      if (pickIdx === -1) break;
      inTree[pickIdx] = 1;
      const fromPin = pins[bestFrom[pickIdx]!]!;
      const toPin = pins[pickIdx]!;
      const key = fromPin < toPin ? `${fromPin}|${toPin}` : `${toPin}|${fromPin}`;
      result.push({
        from: fromPin,
        to: toPin,
        component: pins[0]!,
        source: sourceByPair.get(key) ?? sources[0] ?? -1,
        sources,
      });

      const addedPoint = points[pickIdx]!;
      for (let j = 1; j < count; j += 1) {
        if (inTree[j] === 1) continue;
        const pj = points[j];
        if (pj === null || pj === undefined) continue;
        const d = Math.abs(addedPoint.x - pj.x) + Math.abs(addedPoint.y - pj.y);
        if (d < bestDist[j]!) {
          bestDist[j] = d;
          bestFrom[j] = pickIdx;
        } else if (d === bestDist[j]!) {
          const newPair = `${pins[pickIdx]!}|${pins[j]!}`;
          const oldPair = `${pins[bestFrom[j]!]!}|${pins[j]!}`;
          if (newPair.localeCompare(oldPair) < 0) {
            bestFrom[j] = pickIdx;
          }
        }
      }
    }
  }
  return result;
}

export function visualNetTree(
  wires: ReadonlyArray<readonly [string, string]>,
  pointFor: (pin: string) => RoutePoint | null,
): VisualNetEdge[] {
  return visualNetTreeFromGroups(visualNetGroups(wires), wires, pointFor);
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
/** Body penetration dominates the score so a shorter route never wins by cutting through parts. */
const COLLISION_COST = 100_000;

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

interface IndexedSegment {
  readonly from: RoutePoint;
  readonly to: RoutePoint;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly netId: string | undefined;
}

const SPATIAL_CELL = 64;
const CELL_BIAS = 512;
const CELL_STRIDE = 1024;
const cellKey = (cx: number, cy: number): number =>
  (cx + CELL_BIAS) * CELL_STRIDE + (cy + CELL_BIAS);

class SpatialGrid<T> {
  private readonly cells = new Map<number, number[]>();
  readonly items: T[] = [];
  private stamp = 1;
  private marks = new Int32Array(64);

  insert(item: T, minX: number, minY: number, maxX: number, maxY: number): void {
    const id = this.items.length;
    this.items.push(item);
    if (id >= this.marks.length) {
      const next = new Int32Array(this.marks.length * 2);
      next.set(this.marks);
      this.marks = next;
    }
    const cx0 = Math.floor(minX / SPATIAL_CELL);
    const cx1 = Math.floor(maxX / SPATIAL_CELL);
    const cy0 = Math.floor(minY / SPATIAL_CELL);
    const cy1 = Math.floor(maxY / SPATIAL_CELL);
    for (let cx = cx0; cx <= cx1; cx += 1) {
      for (let cy = cy0; cy <= cy1; cy += 1) {
        const key = cellKey(cx, cy);
        const bucket = this.cells.get(key);
        if (bucket) bucket.push(id);
        else this.cells.set(key, [id]);
      }
    }
  }

  /** Appends the ids of every item near the box to `out`, without allocating per call. */
  collectNear(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    out: number[],
  ): void {
    const mark = (this.stamp += 1);
    const cx0 = Math.floor(minX / SPATIAL_CELL);
    const cx1 = Math.floor(maxX / SPATIAL_CELL);
    const cy0 = Math.floor(minY / SPATIAL_CELL);
    const cy1 = Math.floor(maxY / SPATIAL_CELL);
    for (let cx = cx0; cx <= cx1; cx += 1) {
      for (let cy = cy0; cy <= cy1; cy += 1) {
        const bucket = this.cells.get(cellKey(cx, cy));
        if (bucket === undefined) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          const id = bucket[i]!;
          if (this.marks[id] === mark) continue;
          this.marks[id] = mark;
          out.push(id);
        }
      }
    }
  }

  forEachNear(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    visit: (item: T) => void,
  ): void {
    const mark = (this.stamp += 1);
    const cx0 = Math.floor(minX / SPATIAL_CELL);
    const cx1 = Math.floor(maxX / SPATIAL_CELL);
    const cy0 = Math.floor(minY / SPATIAL_CELL);
    const cy1 = Math.floor(maxY / SPATIAL_CELL);
    for (let cx = cx0; cx <= cx1; cx += 1) {
      for (let cy = cy0; cy <= cy1; cy += 1) {
        const bucket = this.cells.get(cellKey(cx, cy));
        if (bucket === undefined) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          const id = bucket[i]!;
          if (this.marks[id] === mark) continue;
          this.marks[id] = mark;
          visit(this.items[id]!);
        }
      }
    }
  }
}

const toIndexedSegment = (
  segment: { from: RoutePoint; to: RoutePoint },
  netId: string | undefined,
): IndexedSegment => ({
  from: segment.from,
  to: segment.to,
  minX: Math.min(segment.from.x, segment.to.x),
  maxX: Math.max(segment.from.x, segment.to.x),
  minY: Math.min(segment.from.y, segment.to.y),
  maxY: Math.max(segment.from.y, segment.to.y),
  netId,
});

interface RouteScene {
  readonly obstacles: ReadonlyArray<RouteBox>;
  readonly expandedBoxes: ReadonlyArray<RouteBox>;
  readonly boxGrid: SpatialGrid<RouteBox> | null;
  readonly channelXs: ReadonlyArray<number>;
  readonly channelYs: ReadonlyArray<number>;
  readonly existingSegments: ReadonlyArray<IndexedSegment>;
  readonly segmentGrid: SpatialGrid<IndexedSegment> | null;
  readonly clearance: number;
  /** Maze expansions left for the whole layout; the last-resort search is the only unbounded part. */
  readonly gridBudget: { pops: number };
}

const buildChannelCoords = (obstacles: ReadonlyArray<RouteBox>, clearance: number) => {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const box of obstacles) {
    xs.push(box.left - clearance - 2, box.right + clearance + 2);
    ys.push(box.top - clearance - 2, box.bottom + clearance + 2);
  }
  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  const dedupeSorted = (values: number[]) => {
    const out: number[] = [];
    for (const v of values) {
      if (out.length === 0 || out[out.length - 1]! !== v) out.push(v);
    }
    return out;
  };
  return { channelXs: dedupeSorted(xs), channelYs: dedupeSorted(ys) };
};

const nearestSortedChannels = (
  sorted: ReadonlyArray<number>,
  extras: ReadonlyArray<number>,
  centre: number,
  limit = 8,
): number[] => {
  if (sorted.length === 0) {
    return [...new Set(extras)]
      .sort((left, right) => Math.abs(left - centre) - Math.abs(right - centre))
      .slice(0, limit);
  }
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid]! < centre) lo = mid + 1;
    else hi = mid;
  }
  const pool = new Set<number>(extras);
  let left = lo - 1;
  let right = lo;
  for (let taken = 0; taken < limit && (left >= 0 || right < sorted.length); taken += 1) {
    const leftVal = left >= 0 ? sorted[left]! : Number.POSITIVE_INFINITY;
    const rightVal = right < sorted.length ? sorted[right]! : Number.POSITIVE_INFINITY;
    if (Math.abs(leftVal - centre) <= Math.abs(rightVal - centre)) {
      pool.add(leftVal);
      left -= 1;
    } else {
      pool.add(rightVal);
      right += 1;
    }
  }
  return [...pool]
    .sort((a, b) => Math.abs(a - centre) - Math.abs(b - centre))
    .slice(0, limit);
};

const buildRouteScene = (
  obstacles: ReadonlyArray<RouteBox>,
  clearance: number,
  existing?: ReadonlyArray<ReadonlyArray<RoutePoint>>,
  existingNetIds?: ReadonlyArray<string>,
): RouteScene => {
  const expandedBoxes = obstacles.map((box) => expand(box, clearance));
  let boxGrid: SpatialGrid<RouteBox> | null = null;
  if (expandedBoxes.length > 16) {
    boxGrid = new SpatialGrid<RouteBox>();
    for (const box of expandedBoxes) {
      boxGrid.insert(box, box.left, box.top, box.right, box.bottom);
    }
  }
  const { channelXs, channelYs } = buildChannelCoords(obstacles, clearance);

  const existingSegments: IndexedSegment[] = [];
  if (existing !== undefined) {
    for (let index = 0; index < existing.length; index += 1) {
      const netId = existingNetIds?.[index];
      for (const seg of segments(existing[index]!)) {
        existingSegments.push(toIndexedSegment(seg, netId));
      }
    }
  }
  let segmentGrid: SpatialGrid<IndexedSegment> | null = null;
  if (existingSegments.length > 16) {
    segmentGrid = new SpatialGrid<IndexedSegment>();
    for (const seg of existingSegments) {
      segmentGrid.insert(seg, seg.minX - 2, seg.minY - 2, seg.maxX + 2, seg.maxY + 2);
    }
  }
  return {
    obstacles,
    expandedBoxes,
    boxGrid,
    channelXs,
    channelYs,
    existingSegments,
    segmentGrid,
    clearance,
    gridBudget: { pops: GRID_TOTAL_POPS },
  };
};

export interface WireRouter {
  route(input: Omit<RouteWireInput, "obstacles" | "existing" | "existingNetIds" | "clearance">): RoutePoint[];
  addRoute(route: ReadonlyArray<RoutePoint>, netId?: string): void;
}

/**
 * Stateful wire router that pre-indexes part bounding boxes once and incrementally indexes each
 * routed wire, avoiding O(W^2) segment scanning when routing an entire schematic.
 */
export function createWireRouter(
  obstacles: ReadonlyArray<RouteBox>,
  clearance = DEFAULT_CLEARANCE,
): WireRouter {
  const expandedBoxes = obstacles.map((box) => expand(box, clearance));
  const boxGrid = expandedBoxes.length > 16 ? new SpatialGrid<RouteBox>() : null;
  if (boxGrid !== null) {
    for (const box of expandedBoxes) {
      boxGrid.insert(box, box.left, box.top, box.right, box.bottom);
    }
  }
  const { channelXs, channelYs } = buildChannelCoords(obstacles, clearance);
  const existingSegments: IndexedSegment[] = [];
  const segmentGrid = new SpatialGrid<IndexedSegment>();
  const scene: RouteScene = {
    obstacles,
    expandedBoxes,
    boxGrid,
    channelXs,
    channelYs,
    existingSegments,
    segmentGrid,
    clearance,
    gridBudget: { pops: GRID_TOTAL_POPS },
  };
  return {
    route(input) {
      return routeWireWithScene(
        {
          ...input,
          obstacles,
          clearance,
        },
        scene,
      );
    },
    addRoute(route, netId) {
      for (const seg of segments(route)) {
        const indexed = toIndexedSegment(seg, netId);
        existingSegments.push(indexed);
        segmentGrid.insert(
          indexed,
          indexed.minX - 2,
          indexed.minY - 2,
          indexed.maxX + 2,
          indexed.maxY + 2,
        );
      }
    },
  };
}

interface ScoredRoute {
  readonly points: ReadonlyArray<RoutePoint>;
  readonly collision: number;
  readonly overlap: number;
  readonly crossings: number;
  readonly score: number;
}

/** Scratch ids for the two spatial queries in a score; cleared per segment. */
const nearBoxes: number[] = [];
const nearSegments: number[] = [];

/**
 * Scores one candidate route. `skipAbove` is the score of a clean route already in hand: a
 * candidate whose length and bends alone exceed it cannot win, so the spatial scans are skipped.
 */
const scoreRoute = (
  points: ReadonlyArray<RoutePoint>,
  input: RouteWireInput,
  scene: RouteScene,
  skipAbove?: number,
): ScoredRoute | null => {
  const route = segments(points);
  let length = 0;
  for (const segment of route) length += segmentLength(segment);
  const bends = bendCount(route);
  if (skipAbove !== undefined && length + bends * BEND_COST > skipAbove) return null;
  const stub = input.stub ?? DEFAULT_STUB;
  const fromStubLength = input.fromStub ?? stub;
  const toStubLength = input.toStub ?? stub;
  // A pin can sit inside the symbol's viewBox, so the lead leaving it belongs to that part even
  // after the route turns. Any segment incident to the stub is that lead, not a crossing.
  const fromStubPoint = offset(input.from, facingVector(input.from.facing), fromStubLength);
  const toStubPoint = offset(input.to, facingVector(input.to.facing), toStubLength);
  let collision = 0;
  let overlap = 0;
  let crossings = 0;
  for (let index = 0; index < route.length; index += 1) {
    const segment = route[index]!;
    const sMinX = Math.min(segment.from.x, segment.to.x);
    const sMaxX = Math.max(segment.from.x, segment.to.x);
    const sMinY = Math.min(segment.from.y, segment.to.y);
    const sMaxY = Math.max(segment.from.y, segment.to.y);

    nearBoxes.length = 0;
    if (scene.boxGrid !== null) {
      scene.boxGrid.collectNear(sMinX, sMinY, sMaxX, sMaxY, nearBoxes);
      for (let hit = 0; hit < nearBoxes.length; hit += 1) {
        collision += boxOverlap(segment, scene.boxGrid.items[nearBoxes[hit]!]!, input, fromStubPoint, toStubPoint, fromStubLength, toStubLength);
      }
    } else {
      for (const box of scene.expandedBoxes) {
        collision += boxOverlap(segment, box, input, fromStubPoint, toStubPoint, fromStubLength, toStubLength);
      }
    }

    nearSegments.length = 0;
    if (scene.segmentGrid !== null && scene.existingSegments.length > 16) {
      scene.segmentGrid.collectNear(sMinX - 2, sMinY - 2, sMaxX + 2, sMaxY + 2, nearSegments);
      for (let hit = 0; hit < nearSegments.length; hit += 1) {
        const other = scene.segmentGrid.items[nearSegments[hit]!]!;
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
    } else {
      for (const other of scene.existingSegments) {
        if (
          other.maxX < sMinX - 2 ||
          other.minX > sMaxX + 2 ||
          other.maxY < sMinY - 2 ||
          other.minY > sMaxY + 2
        ) {
          continue;
        }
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
  }
  return {
    points,
    collision,
    overlap,
    crossings,
    score:
      length +
      bends * BEND_COST +
      collision * COLLISION_COST +
      overlap * OVERLAP_COST +
      crossings * CROSSING_COST,
  };
};

/** Length of one segment inside a part body, exempting the lead that leaves its own pin. */
const boxOverlap = (
  segment: { from: RoutePoint; to: RoutePoint },
  box: RouteBox,
  input: RouteWireInput,
  fromStubPoint: RoutePoint,
  toStubPoint: RoutePoint,
  fromStubLength: number,
  toStubLength: number,
): number => {
  const sMinX = Math.min(segment.from.x, segment.to.x);
  const sMaxX = Math.max(segment.from.x, segment.to.x);
  const sMinY = Math.min(segment.from.y, segment.to.y);
  const sMaxY = Math.max(segment.from.y, segment.to.y);
  if (box.right <= sMinX || box.left >= sMaxX || box.bottom <= sMinY || box.top >= sMaxY) return 0;
  const touches = (point: RoutePoint) =>
    (same(segment.from.x, point.x, 0.5) && same(segment.from.y, point.y, 0.5)) ||
    (same(segment.to.x, point.x, 0.5) && same(segment.to.y, point.y, 0.5));
  // Only the short lead from the pin to its stub may sit inside the symbol it belongs to. The old
  // rule exempted any segment touching the stub, so a route could run straight through the part.
  let lead = 0;
  if (fromStubLength > 0 && box.ref === input.fromRef && touches(fromStubPoint)) {
    lead += insideLength({ from: input.from, to: fromStubPoint }, box);
  }
  if (toStubLength > 0 && box.ref === input.toRef && touches(toStubPoint)) {
    lead += insideLength({ from: input.to, to: toStubPoint }, box);
  }
  return Math.max(0, insideLength(segment, box) - lead);
};

/**
 * Routes one wire with a short outward stub at each pin, then picks the lowest-cost orthogonal
 * path that avoids part bodies and steers clear of the wires already drawn.
 */
export function routeWire(input: RouteWireInput): RoutePoint[] {
  const scene = buildRouteScene(
    input.obstacles,
    input.clearance ?? DEFAULT_CLEARANCE,
    input.existing,
    input.existingNetIds,
  );
  return routeWireWithScene(input, scene);
}

function routeWireWithScene(input: RouteWireInput, scene: RouteScene): RoutePoint[] {
  const stub = input.stub ?? DEFAULT_STUB;
  const fromStubLength = input.fromStub ?? stub;
  const toStubLength = input.toStub ?? stub;
  const start = input.from;
  const end = input.to;
  const startStub = offset(start, facingVector(input.from.facing), fromStubLength);
  const endStub = offset(end, facingVector(input.to.facing), toStubLength);
  const startDirection = facingVector(input.from.facing);
  const endDirection = facingVector(input.to.facing);

  const heads = (origin: RoutePoint, direction: RoutePoint, target: RoutePoint) => {
    const dx = target.x - origin.x;
    const dy = target.y - origin.y;
    const length = Math.abs(dx) + Math.abs(dy);
    if (length === 0) return false;
    return (dx * direction.x + dy * direction.y) / length >= 0;
  };
  const simpleCandidates: RoutePoint[][] = [];
  if (
    (same(startStub.x, endStub.x) || same(startStub.y, endStub.y)) &&
    heads(start, startDirection, end) &&
    heads(end, endDirection, start)
  ) {
    simpleCandidates.push([start, startStub, endStub, end]);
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
  simpleCandidates.push(horizontalFirst, verticalFirst);

  const pickBest = (routesList: ReadonlyArray<RoutePoint[]>, initialBest?: ScoredRoute) => {
    let bestClean: ScoredRoute | undefined =
      initialBest !== undefined && initialBest.collision <= 0.5 ? initialBest : undefined;
    let bestAny: ScoredRoute | undefined = initialBest;
    for (const candidate of routesList) {
      const scored = scoreRoute(candidate, input, scene, bestClean?.score);
      if (scored === null) continue;
      if (bestAny === undefined || scored.score < bestAny.score) bestAny = scored;
      if (scored.collision <= 0.5 && (bestClean === undefined || scored.score < bestClean.score)) {
        bestClean = scored;
      }
    }
    return bestClean ?? bestAny;
  };

  const settle = (best: ScoredRoute) =>
    best.points.length > 0 ? simplifyRoute(best.points) : [start, startStub, endStub, end];
  const isFullyClean = (scored: ScoredRoute | undefined) =>
    scored !== undefined &&
    scored.collision <= 0.5 &&
    scored.overlap <= 0.5 &&
    scored.crossings === 0;

  // A clean two-corner route is already the shortest orthogonal path with the fewest bends, so no
  // channel detour can score lower. Settle it before searching the rest of the channel set.
  const simpleBest = pickBest(simpleCandidates);
  if (isFullyClean(simpleBest)) return settle(simpleBest!);

  const candidates: RoutePoint[][] = [];
  const outer = Math.max(stub, fromStubLength, toStubLength);
  const xChannels = nearestSortedChannels(
    scene.channelXs,
    [
      (startStub.x + endStub.x) / 2,
      startStub.x,
      endStub.x,
      Math.min(startStub.x, endStub.x) - outer,
      Math.max(startStub.x, endStub.x) + outer,
    ],
    (startStub.x + endStub.x) / 2,
  );
  const yChannels = nearestSortedChannels(
    scene.channelYs,
    [
      (startStub.y + endStub.y) / 2,
      startStub.y,
      endStub.y,
      Math.min(startStub.y, endStub.y) - outer,
      Math.max(startStub.y, endStub.y) + outer,
    ],
    (startStub.y + endStub.y) / 2,
  );
  for (const x of xChannels) {
    candidates.push([start, startStub, { x, y: startStub.y }, { x, y: endStub.y }, endStub, end]);
  }
  for (const y of yChannels) {
    candidates.push([start, startStub, { x: startStub.x, y }, { x: endStub.x, y }, endStub, end]);
  }

  const channelBest = pickBest(candidates, simpleBest);
  if (isFullyClean(channelBest)) return settle(channelBest!);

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
  let best = pickBest(combined, channelBest);
  if (
    best !== undefined &&
    scene.gridBudget.pops > 0 &&
    (best.collision > 0.5 || best.overlap > 0.5 || best.crossings > 0)
  ) {
    const maze = gridRoute(
      input,
      startStub,
      endStub,
      scene,
      Math.min(GRID_CALL_POPS, scene.gridBudget.pops),
    );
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
      const scoredMaze = scoreRoute(mazePoints, input, scene)!;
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
  return best?.points.length ? simplifyRoute(best.points) : [start, startStub, endStub, end];
}

const GRID_STEP = 8;
const GRID_MARGIN = 24;
/**
 * Expansions the last-resort maze may spend on one layout. A jammed sheet sends every wire into
 * that search and rejects nearly all of its answers, so a total budget keeps an edit from freezing
 * the canvas; once it is gone the channel routes are the answer, which is what a jammed sheet drew
 * anyway. A single search that finds a usable detour needs well under the per-call cap; the ones
 * that run past it are the searches that come back worse, so cutting them short costs no routes.
 */
const GRID_TOTAL_POPS = 256_000;
const GRID_CALL_POPS = 32_000;
const GRID_BEND_COST = 5;
const GRID_OVERLAP_COST = 1_000;

/**
 * A* working memory shared by every wire. Buffers only grow, and an epoch stamp stands in for
 * clearing each cost slot, so a crowded sheet never allocates a new grid per wire.
 */
interface GridScratch {
  cells: number;
  states: number;
  blocked: Uint8Array;
  occupancy: Uint8Array;
  costs: Int32Array;
  cameFrom: Int32Array;
  stamp: Int32Array;
  epoch: number;
  heapKeys: Int32Array;
  heapEstimates: Int32Array;
  heapSize: number;
  poppedKey: number;
}

const gridScratch: GridScratch = {
  cells: 0,
  states: 0,
  blocked: new Uint8Array(0),
  occupancy: new Uint8Array(0),
  costs: new Int32Array(0),
  cameFrom: new Int32Array(0),
  stamp: new Int32Array(0),
  epoch: 0,
  heapKeys: new Int32Array(0),
  heapEstimates: new Int32Array(0),
  heapSize: 0,
  poppedKey: 0,
};

function gridSession(cells: number): GridScratch {
  const states = cells * 4;
  if (gridScratch.cells < cells) {
    gridScratch.blocked = new Uint8Array(cells);
    gridScratch.occupancy = new Uint8Array(cells);
    gridScratch.cells = cells;
  }
  if (gridScratch.states < states) {
    gridScratch.costs = new Int32Array(states);
    gridScratch.cameFrom = new Int32Array(states);
    gridScratch.stamp = new Int32Array(states);
    gridScratch.states = states;
  }
  if (gridScratch.heapKeys.length < Math.min(states + 8, 1 << 16)) {
    const capacity = Math.min(states + 8, 1 << 16);
    gridScratch.heapKeys = new Int32Array(capacity);
    gridScratch.heapEstimates = new Int32Array(capacity);
  }
  gridScratch.epoch += 1;
  if (gridScratch.epoch >= 0x3fffffff) {
    gridScratch.stamp.fill(0);
    gridScratch.epoch = 1;
  }
  gridScratch.heapSize = 0;
  gridScratch.blocked.fill(0, 0, cells);
  gridScratch.occupancy.fill(0, 0, cells);
  return gridScratch;
}

function heapPush(scratch: GridScratch, key: number, estimate: number): void {
  if (scratch.heapSize >= scratch.heapKeys.length) {
    const grownKeys = new Int32Array(scratch.heapKeys.length * 2);
    const grownEstimates = new Int32Array(scratch.heapEstimates.length * 2);
    grownKeys.set(scratch.heapKeys);
    grownEstimates.set(scratch.heapEstimates);
    scratch.heapKeys = grownKeys;
    scratch.heapEstimates = grownEstimates;
  }
  const keys = scratch.heapKeys;
  const estimates = scratch.heapEstimates;
  let index = scratch.heapSize;
  scratch.heapSize += 1;
  while (index > 0) {
    const parent = (index - 1) >> 1;
    if (estimates[parent]! <= estimate) break;
    keys[index] = keys[parent]!;
    estimates[index] = estimates[parent]!;
    index = parent;
  }
  keys[index] = key;
  estimates[index] = estimate;
}

/** Pops the cheapest state, returning its estimate and leaving the key in `poppedKey`. */
function heapPop(scratch: GridScratch): number {
  const keys = scratch.heapKeys;
  const estimates = scratch.heapEstimates;
  const firstKey = keys[0]!;
  const firstEstimate = estimates[0]!;
  const lastIndex = scratch.heapSize - 1;
  const lastKey = keys[lastIndex]!;
  const lastEstimate = estimates[lastIndex]!;
  scratch.heapSize = lastIndex;
  scratch.poppedKey = firstKey;
  if (lastIndex === 0) return firstEstimate;
  let index = 0;
  while (true) {
    const left = index * 2 + 1;
    if (left >= lastIndex) break;
    const right = left + 1;
    const child =
      right < lastIndex && estimates[right]! < estimates[left]! ? right : left;
    if (estimates[child]! >= lastEstimate) break;
    keys[index] = keys[child]!;
    estimates[index] = estimates[child]!;
    index = child;
  }
  keys[index] = lastKey;
  estimates[index] = lastEstimate;
  return firstEstimate;
}

/** Last-resort maze search for a crowded corner where every two-channel detour hits a part. */
function gridRoute(
  input: RouteWireInput,
  startStub: RoutePoint,
  endStub: RoutePoint,
  scene: RouteScene,
  budget: number,
): RoutePoint[] | null {
  // The maze must see the whole sheet the same way the channel search does, or its detour can run
  // outside a clipped window and be rejected where a wider search would have found a clean route.
  let minX = Math.min(startStub.x, endStub.x) - GRID_MARGIN;
  let maxX = Math.max(startStub.x, endStub.x) + GRID_MARGIN;
  let minY = Math.min(startStub.y, endStub.y) - GRID_MARGIN;
  let maxY = Math.max(startStub.y, endStub.y) + GRID_MARGIN;
  for (const box of scene.expandedBoxes) {
    if (box.left - GRID_MARGIN < minX) minX = box.left - GRID_MARGIN;
    if (box.right + GRID_MARGIN > maxX) maxX = box.right + GRID_MARGIN;
    if (box.top - GRID_MARGIN < minY) minY = box.top - GRID_MARGIN;
    if (box.bottom + GRID_MARGIN > maxY) maxY = box.bottom + GRID_MARGIN;
  }

  const step = GRID_STEP;
  const spanX = Math.max(GRID_STEP, maxX - minX);
  const spanY = Math.max(GRID_STEP, maxY - minY);
  const cols = Math.max(2, Math.ceil(spanX / step) + 1);
  const rows = Math.max(2, Math.ceil(spanY / step) + 1);
  const cellX = (x: number) => Math.max(0, Math.min(cols - 1, Math.round((x - minX) / step)));
  const cellY = (y: number) => Math.max(0, Math.min(rows - 1, Math.round((y - minY) / step)));
  const worldX = (gx: number) => minX + gx * step;
  const worldY = (gy: number) => minY + gy * step;
  const cellIndex = (gx: number, gy: number) => gy * cols + gx;

  const scratch = gridSession(cols * rows);
  const epoch = scratch.epoch;
  const blocked = scratch.blocked;
  const occupancy = scratch.occupancy;
  const costs = scratch.costs;
  const stamp = scratch.stamp;
  const cameFrom = scratch.cameFrom;

  for (const box of scene.expandedBoxes) {
    if (box.right < minX || box.left > maxX || box.bottom < minY || box.top > maxY) continue;
    const left = cellX(box.left);
    const right = cellX(box.right);
    const top = cellY(box.top);
    const bottom = cellY(box.bottom);
    for (let gy = top; gy <= bottom; gy += 1) {
      const rowOffset = gy * cols;
      for (let gx = left; gx <= right; gx += 1) blocked[rowOffset + gx] = 1;
    }
  }

  const rasterizeSegment = (segment: IndexedSegment) => {
    if (segment.maxX < minX || segment.minX > maxX || segment.maxY < minY || segment.minY > maxY) {
      return;
    }
    const steps = Math.max(1, Math.ceil(segmentLength(segment) / 2));
    for (let index = 0; index <= steps; index += 1) {
      const x = segment.from.x + ((segment.to.x - segment.from.x) * index) / steps;
      const y = segment.from.y + ((segment.to.y - segment.from.y) * index) / steps;
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      occupancy[cellIndex(cellX(x), cellY(y))] = 1;
    }
  };
  if (scene.segmentGrid !== null && scene.existingSegments.length > 16) {
    scene.segmentGrid.forEachNear(minX, minY, maxX, maxY, rasterizeSegment);
  } else {
    for (const segment of scene.existingSegments) rasterizeSegment(segment);
  }

  const startDirection = facingVector(input.from.facing);
  const startX = cellX(startStub.x + startDirection.x * step);
  const startY = cellY(startStub.y + startDirection.y * step);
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
  const startDirectionIndex = directions.findIndex(
    ([dx, dy]) => dx === startDirection.x && dy === startDirection.y,
  );
  const initialDirection = Math.max(0, startDirectionIndex);
  const initialKey = stateKey(startX, startY, initialDirection);
  costs[initialKey] = 0;
  stamp[initialKey] = epoch;
  cameFrom[initialKey] = -1;
  heapPush(scratch, initialKey, Math.abs(startX - goalX) + Math.abs(startY - goalY));

  let goalKey: number | null = null;
  let pops = 0;
  while (scratch.heapSize > 0 && pops < budget) {
    pops += 1;
    const estimate = heapPop(scratch);
    const key = scratch.poppedKey;
    const cell = Math.floor(key / 4);
    const direction = key % 4;
    const gx = cell % cols;
    const gy = Math.floor(cell / cols);
    const cost = costs[key]!;
    if (estimate > cost + Math.abs(gx - goalX) + Math.abs(gy - goalY)) continue;
    if (gx === goalX && gy === goalY) {
      goalKey = key;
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
      const nextKey = stateKey(nx, ny, next);
      if (stamp[nextKey] === epoch && nextCost >= costs[nextKey]!) continue;
      costs[nextKey] = nextCost;
      stamp[nextKey] = epoch;
      cameFrom[nextKey] = key;
      heapPush(scratch, nextKey, nextCost + Math.abs(nx - goalX) + Math.abs(ny - goalY));
    }
  }
  scene.gridBudget.pops -= pops;
  if (goalKey === null) return null;

  const cells: RoutePoint[] = [];
  for (let key = goalKey; key !== -1; key = cameFrom[key]!) {
    const cell = Math.floor(key / 4);
    cells.push({ x: worldX(cell % cols), y: worldY(Math.floor(cell / cols)) });
  }
  cells.reverse();
  return simplifyRoute(cells);
}
