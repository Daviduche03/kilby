import type { CanvasPart } from "@kilby/contracts";

import { partBoundsMm, pinFacing, pinPoint } from "./canvasGeometry.ts";
import { CANVAS_PPM, CANVAS_SHEET_HEIGHT, canvasToPx } from "./canvasLayout.ts";
import {
  createWireRouter,
  simplifyRoute,
  uniqueRouteSegments,
  visualNetGroups,
  visualNetTreeFromGroups,
  type RouteBox,
  type RoutePoint,
  type UniqueRouteSegment,
} from "./canvasRouting.ts";

export type CanvasFacing = "left" | "right" | "up" | "down";

export interface CanvasWireEnd extends RoutePoint {
  readonly facing: CanvasFacing;
}

export interface CanvasWireGeometry {
  readonly routes: RoutePoint[][];
  readonly wires: ReadonlyArray<{
    readonly from: CanvasWireEnd;
    readonly to: CanvasWireEnd;
    readonly fromKey: string;
    readonly toKey: string;
    readonly source: number;
    readonly sources: ReadonlyArray<number>;
  }>;
  readonly visibleSegments: ReadonlyArray<UniqueRouteSegment>;
  readonly busRouteIndices: ReadonlySet<number>;
  /** The rails drawn for ground and supply nets, so a caller can report them. */
  readonly buses: ReadonlyArray<{
    readonly kind: "power" | "ground";
    readonly y: number;
    readonly pins: ReadonlyArray<string>;
  }>;
  readonly junctionPoints: ReadonlyMap<
    string,
    { readonly point: RoutePoint; readonly count: number }
  >;
  readonly obstacles: ReadonlyArray<RouteBox>;
  readonly connectionCount: ReadonlyMap<string, number>;
}

const trunkPoint = (point: RoutePoint, facing: CanvasFacing, length: number): RoutePoint => {
  const dx = facing === "left" ? -1 : facing === "right" ? 1 : 0;
  const dy = facing === "up" ? -1 : facing === "down" ? 1 : 0;
  return { x: point.x + dx * length, y: point.y + dy * length };
};

const leadLength = (
  point: RoutePoint,
  facing: CanvasFacing,
  ref: string,
  obstaclesByRef: ReadonlyMap<string, RouteBox>,
): number => {
  const box = obstaclesByRef.get(ref);
  if (box === undefined) return 6;
  const depth =
    facing === "left"
      ? point.x - box.left
      : facing === "right"
        ? box.right - point.x
        : facing === "up"
          ? point.y - box.top
          : box.bottom - point.y;
  return Math.max(6, depth + 6);
};

/**
 * The exact geometry the Canvas paints. Both the live panel and the agent's rendered image use
 * this so a model refining from the image is looking at the same drawing the user sees.
 */
export function buildCanvasWireGeometry(
  parts: ReadonlyArray<CanvasPart>,
  wires: ReadonlyArray<readonly [string, string]>,
  options?: {
    /** A routing waypoint for one wire, in sheet pixels, keyed by its two pin keys. */
    readonly bendFor?: ((from: string, to: string) => RoutePoint | null) | undefined;
    /**
     * An earlier build to copy routes from. Dragging a part on a large sheet would otherwise
     * reroute every wire on each pointer frame; only the wires that touch the moved part can
     * actually change, so the rest keep their drawn path until the drop rebuilds exactly.
     */
    readonly previous?: CanvasWireGeometry | undefined;
    /** Parts that moved since `previous` was built. */
    readonly movedRefs?: ReadonlySet<string> | undefined;
  },
): CanvasWireGeometry {
  const partsByRef = new Map<string, CanvasPart>();
  const obstaclesByRef = new Map<string, RouteBox>();
  const obstacles: RouteBox[] = [];
  let minTop1 = Number.POSITIVE_INFINITY;
  let minTop2 = Number.POSITIVE_INFINITY;
  let minTopRef = "";
  let maxBottom1 = Number.NEGATIVE_INFINITY;
  let maxBottom2 = Number.NEGATIVE_INFINITY;
  let maxBottomRef = "";

  for (const part of parts) {
    partsByRef.set(part.ref, part);
    const bounds = partBoundsMm(part);
    const box: RouteBox = {
      ref: part.ref,
      left: canvasToPx.x(bounds.left),
      right: canvasToPx.x(bounds.right),
      top: canvasToPx.y(bounds.top),
      bottom: canvasToPx.y(bounds.bottom),
    };
    obstacles.push(box);
    obstaclesByRef.set(part.ref, box);
    if (box.top < minTop1) {
      minTop2 = minTop1;
      minTop1 = box.top;
      minTopRef = box.ref;
    } else if (box.top < minTop2) {
      minTop2 = box.top;
    }
    if (box.bottom > maxBottom1) {
      maxBottom2 = maxBottom1;
      maxBottom1 = box.bottom;
      maxBottomRef = box.ref;
    } else if (box.bottom > maxBottom2) {
      maxBottom2 = box.bottom;
    }
  }

  const pinCache = new Map<string, CanvasWireEnd | null>();
  const pinAt = (key: string): CanvasWireEnd | null => {
    const cached = pinCache.get(key);
    if (cached !== undefined) return cached;
    const dot = key.indexOf(".");
    if (dot <= 0) {
      pinCache.set(key, null);
      return null;
    }
    const ref = key.slice(0, dot);
    const name = key.slice(dot + 1);
    const part = partsByRef.get(ref);
    const pin = part?.pins.find((entry) => entry.name === name);
    if (!part || !pin) {
      pinCache.set(key, null);
      return null;
    }
    const point = pinPoint(part, pin);
    const resolved: CanvasWireEnd = {
      x: canvasToPx.x(point.x),
      y: canvasToPx.y(point.y),
      facing: pinFacing(part, pin),
    };
    pinCache.set(key, resolved);
    return resolved;
  };
  const pointForPin = (key: string): RoutePoint | null => pinAt(key);

  const previous = options?.movedRefs !== undefined && options.movedRefs.size > 0
    ? options.previous
    : undefined;
  const previousBoxes = new Map<string, RouteBox>();
  if (previous !== undefined) {
    for (const box of previous.obstacles) previousBoxes.set(box.ref, box);
  }
  /** A segment crossing a box's interior, stubs included: enough to know a route must be redrawn. */
  const crossesBox = (from: RoutePoint, to: RoutePoint, box: RouteBox): boolean =>
    Math.max(from.x, to.x) > box.left &&
    Math.min(from.x, to.x) < box.right &&
    Math.max(from.y, to.y) > box.top &&
    Math.min(from.y, to.y) < box.bottom;

  /**
   * The route this wire already had, when the edit cannot have changed it. Matching endpoints and
   * pin keys rules out a moved lead; refusing routes that touch the old or new part body rules out
   * a wire the move just blocked.
   */
  const reuseRoute = (
    index: number,
    wire: {
      readonly from: CanvasWireEnd;
      readonly to: CanvasWireEnd;
      readonly fromKey: string;
      readonly toKey: string;
    },
  ): RoutePoint[] | null => {
    if (previous === undefined || options?.movedRefs === undefined) return null;
    const drawn = previous.wires[index];
    const route = previous.routes[index];
    if (drawn === undefined || route === undefined) return null;
    if (drawn.fromKey !== wire.fromKey || drawn.toKey !== wire.toKey) return null;
    const sameEnd = (was: CanvasWireEnd, now: CanvasWireEnd) =>
      was.facing === now.facing && was.x === now.x && was.y === now.y;
    if (!sameEnd(drawn.from, wire.from) || !sameEnd(drawn.to, wire.to)) return null;
    for (const ref of options.movedRefs) {
      for (const box of [obstaclesByRef.get(ref), previousBoxes.get(ref)]) {
        if (box === undefined) continue;
        for (let point = 1; point < route.length; point += 1) {
          if (crossesBox(route[point - 1]!, route[point]!, box)) return null;
        }
      }
    }
    return route;
  };

  const routes: RoutePoint[][] = [];
  const router = createWireRouter(obstacles);
  const busRouteIndices = new Set<number>();
  const buses: Array<{
    kind: "power" | "ground";
    y: number;
    pins: ReadonlyArray<string>;
  }> = [];
  const renderedWires: Array<CanvasWireGeometry["wires"][number]> = [];
  const visualGroups = visualNetGroups(wires);
  const busGroups: Array<{
    readonly group: (typeof visualGroups)[number];
    readonly kind: "power" | "ground";
    readonly symbolRef: string;
  }> = [];
  const nonBusGroups: Array<(typeof visualGroups)[number]> = [];

  for (const group of visualGroups) {
    const powerPin =
      group.pins.length >= 3
        ? group.pins.find((key) => {
            const dot = key.indexOf(".");
            if (dot <= 0) return false;
            const symbol = partsByRef.get(key.slice(0, dot))?.symbol ?? "";
            return symbol.startsWith("vcc_") || symbol.startsWith("ground_");
          })
        : undefined;
    if (powerPin === undefined) {
      nonBusGroups.push(group);
      continue;
    }
    const ref = powerPin.slice(0, powerPin.indexOf("."));
    const symbol = partsByRef.get(ref)?.symbol ?? "";
    busGroups.push({
      group,
      kind: symbol.startsWith("ground_") ? "ground" : "power",
      symbolRef: ref,
    });
  }
  busGroups.sort((left, right) => left.kind.localeCompare(right.kind));
  const visualEdges = visualNetTreeFromGroups(nonBusGroups, wires, pointForPin);

  const connectionCount = new Map<string, number>();
  for (const edge of visualEdges) {
    connectionCount.set(edge.from, (connectionCount.get(edge.from) ?? 0) + 1);
    connectionCount.set(edge.to, (connectionCount.get(edge.to) ?? 0) + 1);
  }
  for (const { group } of busGroups) {
    for (const key of group.pins) {
      connectionCount.set(key, (connectionCount.get(key) ?? 0) + 1);
    }
  }

  for (const { group, kind, symbolRef } of busGroups) {
    const sheetBottom = CANVAS_SHEET_HEIGHT * CANVAS_PPM;
    // Anchor the rail to the circuit, not to the power symbol. A ground dropped well below the
    // design used to drag the rail below itself, so every other tap had to run around it.
    const symbolBox = obstaclesByRef.get(symbolRef);
    const minCircuitTop =
      obstacles.length > 1 && minTopRef === symbolRef ? minTop2 : minTop1;
    const maxCircuitBottom =
      obstacles.length > 1 && maxBottomRef === symbolRef ? maxBottom2 : maxBottom1;
    const busY =
      kind === "power"
        ? Math.max(
            6,
            minCircuitTop - 18,
            (symbolBox?.bottom ?? Number.NEGATIVE_INFINITY) + 12,
          )
        : Math.min(
            sheetBottom - 6,
            maxCircuitBottom + 18,
            (symbolBox?.top ?? Number.POSITIVE_INFINITY) - 12,
          );
    const taps: RoutePoint[] = [];
    const representative = group.pins[0]!;
    for (const key of group.pins) {
      const pin = pinAt(key);
      if (pin === null) continue;
      const ref = key.slice(0, key.indexOf("."));
      const targetFacing: CanvasFacing = kind === "power" ? "down" : "up";
      const target = { x: pin.x, y: busY };
      const tap = {
        from: pin,
        to: { x: target.x, y: target.y, facing: targetFacing },
        fromKey: key,
        toKey: `bus:${kind}:${representative}`,
        source: group.sources[0] ?? -1,
        sources: group.sources,
      };
      const simplified =
        reuseRoute(routes.length, tap) ??
        simplifyRoute(
          router.route({
            from: { x: pin.x, y: pin.y, facing: pin.facing },
            fromRef: ref,
            to: { ...target, facing: targetFacing },
            toRef: "__canvas_power_bus__",
            netId: representative,
            fromStub: leadLength(pin, pin.facing, ref, obstaclesByRef),
            toStub: 0,
          }),
        );
      routes.push(simplified);
      router.addRoute(simplified, representative);
      taps.push(target);
      renderedWires.push(tap);
    }
    if (taps.length > 0) buses.push({ kind, y: busY, pins: group.pins });
    const railTaps: RoutePoint[] = [];
    for (const tap of [...taps].sort((left, right) => left.x - right.x)) {
      const previous = railTaps[railTaps.length - 1];
      if (previous !== undefined && Math.abs(previous.x - tap.x) < 0.1) continue;
      railTaps.push(tap);
    }
    if (railTaps.length > 1) {
      // One route per gap, so each tap is a real branch point: the rail splits into visible
      // segments there and a junction dot appears where a tap meets it.
      for (let index = 1; index < railTaps.length; index += 1) {
        const from = railTaps[index - 1]!;
        const to = railTaps[index]!;
        busRouteIndices.add(routes.length);
        const railSegment = [from, to];
        routes.push(railSegment);
        router.addRoute(railSegment, representative);
        renderedWires.push({
          from: {
            x: from.x,
            y: from.y,
            facing: kind === "power" ? "right" : "left",
          },
          to: {
            x: to.x,
            y: to.y,
            facing: kind === "power" ? "left" : "right",
          },
          fromKey: `bus:${kind}:${representative}:${index}:start`,
          toKey: `bus:${kind}:${representative}:${index}:end`,
          source: group.sources[0] ?? -1,
          sources: group.sources,
        });
      }
    }
  }

  for (const { from: fromKey, to: toKey, source, sources, component } of visualEdges) {
    const from = pinAt(fromKey);
    const to = pinAt(toKey);
    if (from === null || to === null) continue;
    if (![from.x, from.y, to.x, to.y].every(Number.isFinite)) continue;

    const drawn = { from, to, fromKey, toKey, source, sources };
    const reused = reuseRoute(routes.length, drawn);
    if (reused !== null) {
      routes.push(reused);
      router.addRoute(reused, component);
      renderedWires.push(drawn);
      continue;
    }

    const fromRef = fromKey.slice(0, fromKey.indexOf("."));
    const toRef = toKey.slice(0, toKey.indexOf("."));
    const fromLead = leadLength(from, from.facing, fromRef, obstaclesByRef);
    const toLead = leadLength(to, to.facing, toRef, obstaclesByRef);
    const fromTrunk =
      (connectionCount.get(fromKey) ?? 0) > 1 ? trunkPoint(from, from.facing, fromLead) : null;
    const toTrunk =
      (connectionCount.get(toKey) ?? 0) > 1 ? trunkPoint(to, to.facing, toLead) : null;
    const manual = options?.bendFor?.(fromKey, toKey) ?? null;
    const middle = manual
      ? [from, { x: manual.x, y: from.y }, manual, { x: to.x, y: manual.y }, to]
      : router.route({
          from: { ...(fromTrunk ?? from), facing: from.facing },
          fromRef,
          to: { ...(toTrunk ?? to), facing: to.facing },
          toRef,
          netId: component,
          fromStub: fromTrunk ? 0 : fromLead,
          toStub: toTrunk ? 0 : toLead,
        });
    const simplified = simplifyRoute([
      ...(fromTrunk ? [from, fromTrunk] : []),
      ...middle,
      ...(toTrunk ? [toTrunk, to] : []),
    ]);
    routes.push(simplified);
    router.addRoute(simplified, component);
    renderedWires.push(drawn);
  }

  const junctionPoints = new Map<string, { point: RoutePoint; count: number }>();
  for (const route of routes) {
    for (const point of route) {
      const key = `${Math.round(point.x * 10) / 10},${Math.round(point.y * 10) / 10}`;
      const current = junctionPoints.get(key);
      if (current) current.count += 1;
      else junctionPoints.set(key, { point, count: 1 });
    }
  }

  return {
    routes,
    wires: renderedWires,
    visibleSegments: uniqueRouteSegments(routes),
    busRouteIndices,
    buses,
    junctionPoints,
    obstacles,
    connectionCount,
  };
}
