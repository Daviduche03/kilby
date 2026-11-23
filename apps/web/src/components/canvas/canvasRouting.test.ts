import { describe, expect, it } from "vite-plus/test";

import { CANVAS_PPM, CANVAS_SHEET_HEIGHT, CANVAS_SHEET_WIDTH } from "./CanvasStage";
import { separateCanvasParts } from "@t3tools/shared/canvasModel";
import {
  routeToPoints,
  routeWire,
  simplifyRoute,
  uniqueRouteSegments,
  visualNetTree,
  type RouteBox,
  type RoutePoint,
} from "@t3tools/shared/canvasRouting";
import { partBox, pinFacing, pinPoint, symbolPins } from "./sampleCircuit";

const box: RouteBox = { ref: "U1", left: 40, right: 60, top: 40, bottom: 60 };

const crosses = (points: ReturnType<typeof routeWire>, obstacle: RouteBox): boolean => {
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]!;
    const to = points[index]!;
    if (from.y === to.y && from.y > obstacle.top && from.y < obstacle.bottom) {
      const low = Math.min(from.x, to.x);
      const high = Math.max(from.x, to.x);
      if (high > obstacle.left && low < obstacle.right) return true;
    }
    if (from.x === to.x && from.x > obstacle.left && from.x < obstacle.right) {
      const low = Math.min(from.y, to.y);
      const high = Math.max(from.y, to.y);
      if (high > obstacle.top && low < obstacle.bottom) return true;
    }
  }
  return false;
};

const segmentsCrossWithoutJunction = (
  a: { readonly from: RoutePoint; readonly to: RoutePoint },
  b: { readonly from: RoutePoint; readonly to: RoutePoint },
  allowBranch = false,
): boolean => {
  const aHorizontal = Math.abs(a.from.y - a.to.y) <= 1.5;
  const bHorizontal = Math.abs(b.from.y - b.to.y) <= 1.5;
  if (aHorizontal === bHorizontal) return false;
  const horizontal = aHorizontal ? a : b;
  const vertical = aHorizontal ? b : a;
  const x = vertical.from.x;
  const y = horizontal.from.y;
  if (
    Math.abs(horizontal.from.y - vertical.from.y) >= 0.5 ||
    x < Math.min(horizontal.from.x, horizontal.to.x) - 0.5 ||
    x > Math.max(horizontal.from.x, horizontal.to.x) + 0.5 ||
    y < Math.min(vertical.from.y, vertical.to.y) - 0.5 ||
    y > Math.max(vertical.from.y, vertical.to.y) + 0.5
  ) {
    return false;
  }
  const atEndpoint = (point: RoutePoint, end: RoutePoint) =>
    Math.abs(point.x - end.x) < 0.5 && Math.abs(point.y - end.y) < 0.5;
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
  ) {
    return false;
  }
  return !sharedEndpoint;
};

describe("routeWire", () => {
  it("routes around a part body instead of through it", () => {
    const points = routeWire({
      from: { x: 20, y: 50, facing: "right" },
      fromRef: "R1",
      to: { x: 80, y: 50, facing: "left" },
      toRef: "R2",
      obstacles: [box],
    });
    expect(crosses(points, box)).toBe(false);
    expect(points[0]).toEqual({ x: 20, y: 50 });
    expect(points.at(-1)).toEqual({ x: 80, y: 50 });
  });

  it("leaves each pin outward before turning", () => {
    const points = routeWire({
      from: { x: 20, y: 50, facing: "right" },
      fromRef: "R1",
      to: { x: 80, y: 20, facing: "left" },
      toRef: "R2",
      obstacles: [box],
    });
    expect(points[1]!.x).toBeGreaterThan(20);
    expect(points.at(-2)!.x).toBeLessThan(80);
    expect(crosses(points, box)).toBe(false);
  });

  it("does not route a wire through its own source part when the pin faces away", () => {
    const points = routeWire({
      from: { x: 40, y: 30, facing: "up" },
      fromRef: "U1",
      to: { x: 100, y: 20, facing: "left" },
      toRef: "R2",
      obstacles: [box],
    });
    expect(crosses(points, box)).toBe(false);
  });

  it("simplifies collinear points but keeps corners and ends", () => {
    const points = simplifyRoute([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
      { x: 30, y: 10 },
    ]);
    expect(points).toEqual([
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 10 },
      { x: 30, y: 10 },
    ]);
  });

  it("turns the route into an SVG point list", () => {
    expect(
      routeToPoints([
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
      ]),
    ).toBe("0,0 10,0 10,10");
  });
});

describe("visualNetTree", () => {
  it("renders a shared net as a tree instead of several independent runs to VCC", () => {
    const edges = [
      ["BT1.1", "VCC.1"],
      ["R1.1", "VCC.1"],
      ["R2.1", "VCC.1"],
      ["R3.1", "VCC.1"],
      ["R4.1", "VCC.1"],
    ] as const;
    const points: Record<string, RoutePoint> = {
      "BT1.1": { x: 0, y: 100 },
      "R1.1": { x: 20, y: 40 },
      "R2.1": { x: 80, y: 40 },
      "R3.1": { x: 35, y: 20 },
      "R4.1": { x: 65, y: 20 },
      "VCC.1": { x: 50, y: 0 },
    };
    const tree = visualNetTree(edges, (pin) => points[pin] ?? null);
    expect(tree).toHaveLength(5);
    expect(tree.some((edge) => edge.from === "VCC.1" && edge.to === "R4.1")).toBe(false);
    expect(new Set(tree.flatMap((edge) => [edge.from, edge.to]))).toEqual(
      new Set(Object.keys(points)),
    );
  });

  it("keeps disconnected nets separate", () => {
    const tree = visualNetTree(
      [
        ["R1.1", "R2.1"],
        ["C1.1", "C2.1"],
      ],
      (pin) => ({ x: pin.startsWith("R") ? 0 : 100, y: 0 }),
    );
    expect(tree).toHaveLength(2);
    expect(tree.every((edge) => edge.from.startsWith(edge.to[0]!))).toBe(true);
  });
});

it("draws a shared wire trunk once and splits it at the branch", () => {
  const segments = uniqueRouteSegments([
    [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 30, y: 0 },
    ],
    [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 15 },
    ],
  ]);
  expect(segments).toEqual([
    { from: { x: 0, y: 0 }, to: { x: 10, y: 0 }, routes: [0, 1] },
    { from: { x: 10, y: 0 }, to: { x: 30, y: 0 }, routes: [0] },
    { from: { x: 10, y: 0 }, to: { x: 10, y: 15 }, routes: [1] },
  ]);
});

// The cross-coupled two-transistor design an agent drew in a real thread. Its power rails are the
// worst case: five wires converge on each of VCC and GND.
const agentParts = [
  { ref: "BT1", symbol: "battery_vert", x: -34, y: 0 },
  { ref: "VCC", symbol: "vcc_down", x: 0, y: 24 },
  { ref: "GND", symbol: "ground_down", x: 0, y: -24 },
  { ref: "Q1", symbol: "npn_bipolar_transistor_down", x: -16, y: 0 },
  { ref: "Q2", symbol: "npn_bipolar_transistor_down", x: 16, y: 0 },
  { ref: "R3", symbol: "resistor_down", x: -16, y: 16 },
  { ref: "R4", symbol: "resistor_down", x: 16, y: 16 },
  { ref: "D1", symbol: "led_down", x: -16, y: 8.5 },
  { ref: "D2", symbol: "led_down", x: 16, y: 8.5 },
  { ref: "R1", symbol: "resistor_down", x: -27, y: 12 },
  { ref: "R2", symbol: "resistor_down", x: 27, y: 12 },
  { ref: "C1", symbol: "capacitor_right", x: 0, y: 9 },
  { ref: "C2", symbol: "capacitor_right", x: 0, y: -9 },
] as const;

const agentWires = [
  ["BT1.1", "VCC.1"],
  ["R3.1", "VCC.1"],
  ["R4.1", "VCC.1"],
  ["R1.1", "VCC.1"],
  ["R2.1", "VCC.1"],
  ["BT1.2", "GND.1"],
  ["Q1.3", "GND.1"],
  ["Q2.3", "GND.1"],
  ["R3.2", "D1.1"],
  ["D1.2", "Q1.1"],
  ["R4.2", "D2.1"],
  ["D2.2", "Q2.1"],
  ["R1.2", "Q1.2"],
  ["R2.2", "Q2.2"],
  ["C1.1", "Q1.1"],
  ["C1.2", "Q2.2"],
  ["C2.1", "Q1.2"],
  ["C2.2", "Q2.1"],
] as const;

it("routes the real two-transistor design without crossing a third part", () => {
  const placed = agentParts.map((part) => ({
    ...part,
    value: "",
    rotation: 0 as const,
    pins: symbolPins(part.symbol),
  }));
  const parts = separateCanvasParts(placed);
  const xs = parts.map((part) => part.x);
  const ys = parts.map((part) => part.y);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(85);
  expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(60);
  const px = (mm: number) => (mm + CANVAS_SHEET_WIDTH / 2) * CANVAS_PPM;
  const py = (mm: number) => (CANVAS_SHEET_HEIGHT / 2 - mm) * CANVAS_PPM;
  const boxes: RouteBox[] = parts.map((part) => {
    const box = partBox(part);
    const x = px(part.x);
    const y = py(part.y);
    return {
      ref: part.ref,
      left: x - (box.width * CANVAS_PPM) / 2,
      right: x + (box.width * CANVAS_PPM) / 2,
      top: y - (box.height * CANVAS_PPM) / 2,
      bottom: y + (box.height * CANVAS_PPM) / 2,
    };
  });
  const pinFor = (key: string) => {
    const dot = key.indexOf(".");
    const ref = key.slice(0, dot);
    const name = key.slice(dot + 1);
    const part = parts.find((entry) => entry.ref === ref)!;
    const pin = part.pins.find((entry) => entry.name === name)!;
    const point = pinPoint(part, pin);
    return {
      x: px(point.x),
      y: py(point.y),
      facing: pinFacing(part, pin),
      ref,
    };
  };
  const leadFor = (pin: ReturnType<typeof pinFor>) => {
    const box = boxes.find((entry) => entry.ref === pin.ref)!;
    const depth =
      pin.facing === "left"
        ? pin.x - box.left
        : pin.facing === "right"
          ? box.right - pin.x
          : pin.facing === "up"
            ? pin.y - box.top
            : box.bottom - pin.y;
    return Math.max(6, depth + 6);
  };

  const netTree = visualNetTree(agentWires, (key) => {
    const pin = pinFor(key);
    return { x: pin.x, y: pin.y };
  });
  expect(
    netTree.filter((edge) => edge.from === "VCC.1" || edge.to === "VCC.1").length,
  ).toBeLessThan(5);
  const routes: Array<ReadonlyArray<{ x: number; y: number }>> = [];
  const routeNetIds: string[] = [];
  let totalBends = 0;
  for (const { from: fromKey, to: toKey, component } of netTree) {
    const fromRef = fromKey.slice(0, fromKey.indexOf("."));
    const toRef = toKey.slice(0, toKey.indexOf("."));
    const from = pinFor(fromKey);
    const to = pinFor(toKey);
    const route = routeWire({
      from,
      fromRef,
      to,
      toRef,
      obstacles: boxes,
      existing: routes,
      existingNetIds: routeNetIds,
      netId: component,
      fromStub: leadFor(from),
      toStub: leadFor(to),
    });
    routes.push(route);
    routeNetIds.push(component);
    for (let index = 2; index < route.length; index += 1) {
      const previous = route[index - 2]!;
      const current = route[index - 1]!;
      const next = route[index]!;
      if ((previous.x === current.x) !== (current.x === next.x)) totalBends += 1;
    }
    for (let index = 1; index < route.length; index += 1) {
      const segment = { from: route[index - 1]!, to: route[index]! };
      for (const box of boxes) {
        if (
          (index === 1 && box.ref === fromRef) ||
          (index === route.length - 1 && box.ref === toRef)
        )
          continue;
        const inside =
          segment.from.y === segment.to.y
            ? segment.from.y > box.top &&
              segment.from.y < box.bottom &&
              Math.max(segment.from.x, segment.to.x) > box.left &&
              Math.min(segment.from.x, segment.to.x) < box.right
            : segment.from.x > box.left &&
              segment.from.x < box.right &&
              Math.max(segment.from.y, segment.to.y) > box.top &&
              Math.min(segment.from.y, segment.to.y) < box.bottom;
        expect(inside, `${fromKey}->${toKey} crosses ${box.ref}`).toBe(false);
      }
    }
  }
  expect(totalBends / routes.length).toBeLessThan(7);
  let crossings = 0;
  for (let left = 0; left < routes.length; left += 1) {
    for (let right = left + 1; right < routes.length; right += 1) {
      const a = routes[left]!;
      const b = routes[right]!;
      for (let aIndex = 1; aIndex < a.length; aIndex += 1) {
        for (let bIndex = 1; bIndex < b.length; bIndex += 1) {
          if (
            segmentsCrossWithoutJunction(
              { from: a[aIndex - 1]!, to: a[aIndex]! },
              { from: b[bIndex - 1]!, to: b[bIndex]! },
              routeNetIds[left] === routeNetIds[right],
            )
          ) {
            crossings += 1;
          }
        }
      }
    }
  }
  expect(crossings).toBe(0);
  const rawLength = routes.reduce((sum, route) => {
    let length = 0;
    for (let index = 1; index < route.length; index += 1) {
      length +=
        Math.abs(route[index]!.x - route[index - 1]!.x) +
        Math.abs(route[index]!.y - route[index - 1]!.y);
    }
    return sum + length;
  }, 0);
  const drawnLength = uniqueRouteSegments(routes).reduce(
    (sum, segment) =>
      sum + Math.abs(segment.to.x - segment.from.x) + Math.abs(segment.to.y - segment.from.y),
    0,
  );
  expect(drawnLength).toBeLessThan(rawLength);
});
