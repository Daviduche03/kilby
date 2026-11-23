import type { CanvasPart } from "@t3tools/contracts";

import { partBoundsMm, pinFacing, pinPoint } from "./canvasGeometry.ts";
import { CANVAS_PPM, CANVAS_SHEET_HEIGHT, canvasToPx } from "./canvasLayout.ts";
import {
  routeWire,
  simplifyRoute,
  uniqueRouteSegments,
  visualNetGroups,
  visualNetTree,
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
  obstacles: ReadonlyArray<RouteBox>,
): number => {
  const box = obstacles.find((obstacle) => obstacle.ref === ref);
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
  },
): CanvasWireGeometry {
  const obstacles: RouteBox[] = parts.map((part) => {
    const bounds = partBoundsMm(part);
    return {
      ref: part.ref,
      left: canvasToPx.x(bounds.left),
      right: canvasToPx.x(bounds.right),
      top: canvasToPx.y(bounds.top),
      bottom: canvasToPx.y(bounds.bottom),
    };
  });
  const pinAt = (key: string): CanvasWireEnd | null => {
    const dot = key.indexOf(".");
    if (dot <= 0) return null;
    const ref = key.slice(0, dot);
    const name = key.slice(dot + 1);
    const part = parts.find((entry) => entry.ref === ref);
    const pin = part?.pins.find((entry) => entry.name === name);
    if (!part || !pin) return null;
    const point = pinPoint(part, pin);
    return {
      x: canvasToPx.x(point.x),
      y: canvasToPx.y(point.y),
      facing: pinFacing(part, pin),
    };
  };
  const pointForPin = (key: string): RoutePoint | null => {
    const pin = pinAt(key);
    return pin === null ? null : { x: pin.x, y: pin.y };
  };

  const routes: RoutePoint[][] = [];
  const routeNetIds: string[] = [];
  const busRouteIndices = new Set<number>();
  const buses: Array<{
    kind: "power" | "ground";
    y: number;
    pins: ReadonlyArray<string>;
  }> = [];
  const renderedWires: Array<CanvasWireGeometry["wires"][number]> = [];
  const visualGroups = visualNetGroups(wires);
  const busGroups = visualGroups
    .map((group) => {
      const powerPin = group.pins.find((key) => {
        const ref = key.slice(0, key.indexOf("."));
        const symbol = parts.find((part) => part.ref === ref)?.symbol ?? "";
        return symbol.startsWith("vcc_") || symbol.startsWith("ground_");
      });
      if (powerPin === undefined || group.pins.length < 3) return null;
      const ref = powerPin.slice(0, powerPin.indexOf("."));
      const symbol = parts.find((part) => part.ref === ref)?.symbol ?? "";
      return {
        group,
        kind: symbol.startsWith("ground_") ? ("ground" as const) : ("power" as const),
        symbolRef: ref,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((left, right) => left.kind.localeCompare(right.kind));
  const busSources = new Set(busGroups.flatMap(({ group }) => group.sources));
  const visualEdges = visualNetTree(wires, pointForPin).filter(
    (edge) => !edge.sources.some((source) => busSources.has(source)),
  );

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
    const anchors = obstacles.filter((box) => box.ref !== symbolRef);
    const circuit = anchors.length > 0 ? anchors : obstacles;
    const symbolBox = obstacles.find((box) => box.ref === symbolRef);
    const busY =
      kind === "power"
        ? Math.max(
            6,
            Math.min(...circuit.map((box) => box.top)) - 18,
            (symbolBox?.bottom ?? Number.NEGATIVE_INFINITY) + 12,
          )
        : Math.min(
            sheetBottom - 6,
            Math.max(...circuit.map((box) => box.bottom)) + 18,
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
      const route = routeWire({
        from: { x: pin.x, y: pin.y, facing: pin.facing },
        fromRef: ref,
        to: { ...target, facing: targetFacing },
        toRef: "__canvas_power_bus__",
        obstacles,
        existing: routes,
        existingNetIds: routeNetIds,
        netId: representative,
        fromStub: leadLength(pin, pin.facing, ref, obstacles),
        toStub: 0,
      });
      routes.push(simplifyRoute(route));
      routeNetIds.push(representative);
      taps.push(target);
      renderedWires.push({
        from: pin,
        to: { x: target.x, y: target.y, facing: targetFacing },
        fromKey: key,
        toKey: `bus:${kind}:${representative}`,
        source: group.sources[0] ?? -1,
        sources: group.sources,
      });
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
        routes.push([from, to]);
        routeNetIds.push(representative);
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

    const fromTrunk =
      (connectionCount.get(fromKey) ?? 0) > 1
        ? trunkPoint(
            from,
            from.facing,
            leadLength(from, from.facing, fromKey.slice(0, fromKey.indexOf(".")), obstacles),
          )
        : null;
    const toTrunk =
      (connectionCount.get(toKey) ?? 0) > 1
        ? trunkPoint(
            to,
            to.facing,
            leadLength(to, to.facing, toKey.slice(0, toKey.indexOf(".")), obstacles),
          )
        : null;
    const manual = options?.bendFor?.(fromKey, toKey) ?? null;
    const middle = manual
      ? [from, { x: manual.x, y: from.y }, manual, { x: to.x, y: manual.y }, to]
      : routeWire({
          from: { ...(fromTrunk ?? from), facing: from.facing },
          fromRef: fromKey.slice(0, fromKey.indexOf(".")),
          to: { ...(toTrunk ?? to), facing: to.facing },
          toRef: toKey.slice(0, toKey.indexOf(".")),
          obstacles,
          existing: routes,
          existingNetIds: routeNetIds,
          netId: component,
          ...(fromTrunk
            ? { fromStub: 0 }
            : {
                fromStub: leadLength(
                  from,
                  from.facing,
                  fromKey.slice(0, fromKey.indexOf(".")),
                  obstacles,
                ),
              }),
          ...(toTrunk
            ? { toStub: 0 }
            : { toStub: leadLength(to, to.facing, toKey.slice(0, toKey.indexOf(".")), obstacles) }),
        });
    routes.push(
      simplifyRoute([
        ...(fromTrunk ? [from, fromTrunk] : []),
        ...middle,
        ...(toTrunk ? [toTrunk, to] : []),
      ]),
    );
    routeNetIds.push(component);
    renderedWires.push({ from, to, fromKey, toKey, source, sources });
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
