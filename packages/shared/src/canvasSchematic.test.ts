import { describe, expect, it } from "vite-plus/test";

import { buildCanvasWireGeometry } from "./canvasSchematic.ts";
import { symbolPins } from "./canvasSymbols.ts";

const part = (ref: string, symbol: string, x: number, y: number) => ({
  ref,
  symbol,
  value: "",
  x,
  y,
  pins: symbolPins(symbol),
});

const sharedRailParts = [
  part("BT1", "battery_vert", -40, 0),
  part("R1", "resistor_down", -20, 18),
  part("R2", "resistor_down", 0, 18),
  part("R3", "resistor_down", 20, 18),
  part("R4", "resistor_down", 40, 18),
  part("VCC", "vcc_down", 0, 40),
];

const sharedRailWires = [
  ["BT1.1", "VCC.1"],
  ["R1.1", "VCC.1"],
  ["R2.1", "VCC.1"],
  ["R3.1", "VCC.1"],
  ["R4.1", "VCC.1"],
] as const;

describe("buildCanvasWireGeometry power buses", () => {
  it("splits a shared rail at every tap so the joins become junctions", () => {
    const geometry = buildCanvasWireGeometry(sharedRailParts, sharedRailWires);
    expect(geometry.buses).toHaveLength(1);
    const busY = geometry.buses[0]!.y;

    const busRoutes = [...geometry.busRouteIndices].map((index) => geometry.routes[index]!);
    expect(busRoutes).toHaveLength(4);
    expect(busRoutes.flatMap((route) => route.map((point) => point.y))).toEqual(
      Array.from({ length: 8 }, () => busY),
    );

    const busSegments = geometry.visibleSegments.filter((segment) =>
      segment.routes.some((index) => geometry.busRouteIndices.has(index)),
    );
    expect(busSegments).toHaveLength(4);

    const junctionCounts = [...geometry.junctionPoints.values()]
      .filter((junction) => junction.point.y === busY)
      .map((junction) => junction.count);
    expect(junctionCounts.filter((count) => count > 2)).toHaveLength(3);
  });

  it("keeps two separate supplies on separate rails", () => {
    const parts = [
      part("VCC1", "vcc_down", -30, 30),
      part("RA1", "resistor_down", -40, 0),
      part("RA2", "resistor_down", -20, 0),
      part("VCC2", "vcc_down", 30, 30),
      part("RB1", "resistor_down", 20, 0),
      part("RB2", "resistor_down", 40, 0),
    ];
    const geometry = buildCanvasWireGeometry(parts, [
      ["RA1.1", "VCC1.1"],
      ["RA2.1", "VCC1.1"],
      ["RB1.1", "VCC2.1"],
      ["RB2.1", "VCC2.1"],
    ]);
    expect(geometry.buses).toHaveLength(2);
    expect(geometry.buses.map((bus) => [...bus.pins].sort())).toEqual([
      ["RA1.1", "RA2.1", "VCC1.1"],
      ["RB1.1", "RB2.1", "VCC2.1"],
    ]);

    const spans = [...geometry.busRouteIndices]
      .map((index) => geometry.routes[index]!)
      .map(([from, to]) => ({ low: Math.min(from!.x, to!.x), high: Math.max(from!.x, to!.x) }))
      .sort((left, right) => left.low - right.low);
    let clusters = 0;
    let reach = Number.NEGATIVE_INFINITY;
    for (const span of spans) {
      if (span.low > reach) clusters += 1;
      reach = Math.max(reach, span.high);
    }
    expect(clusters).toBe(2);
  });
});
