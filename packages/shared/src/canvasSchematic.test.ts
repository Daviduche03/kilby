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
    // Each rail piece spans from one tap to the next.
    const spans = busRoutes.map((route) => {
      const xs = route.map((point) => point.x);
      return [Math.min(...xs), Math.max(...xs)];
    });
    expect(spans.map(([from]) => Math.round(from! * 100) / 100)).toEqual([
      151.65, 250, 350, 450,
    ]);
    expect(spans.map(([, to]) => Math.round(to! * 100) / 100)).toEqual([
      250, 350, 450, 550,
    ]);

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

describe("buildCanvasWireGeometry drag reuse", () => {
  // Three independent links, far enough apart that moving one part cannot reach the others.
  const parts = [
    part("A1", "resistor_down", -90, 0),
    part("A2", "resistor_down", -50, 0),
    part("B1", "resistor_down", -10, 0),
    part("B2", "resistor_down", 30, 0),
    part("C1", "resistor_down", 70, 0),
    part("C2", "resistor_down", 110, 0),
  ];
  const wires = [
    ["A1.2", "A2.1"],
    ["B1.2", "B2.1"],
    ["C1.2", "C2.1"],
  ] as const;
  const movedParts = parts.map((entry) => (entry.ref === "B2" ? { ...entry, y: entry.y + 12 } : entry));

  it("copies routes the dragged part cannot reach and redraws the ones it can", () => {
    const before = buildCanvasWireGeometry(parts, wires);
    const during = buildCanvasWireGeometry(movedParts, wires, {
      previous: before,
      movedRefs: new Set(["B2"]),
    });
    const exact = buildCanvasWireGeometry(movedParts, wires);

    expect(during.routes).toHaveLength(before.routes.length);
    // Untouched links are the very same arrays: nothing was rerouted for them.
    expect(during.routes[0]).toBe(before.routes[0]);
    expect(during.routes[2]).toBe(before.routes[2]);
    // The moved link follows its pin, exactly as the drop-time rebuild will draw it.
    expect(during.routes[1]).not.toBe(before.routes[1]);
    expect(during.routes[1]).toEqual(exact.routes[1]);
  });

  it("keeps every drag frame identical to a fresh build for the wires at the part", () => {
    const before = buildCanvasWireGeometry(parts, wires);
    // A drag reuses the pre-drag drawing on every frame, so drifting the part must not accumulate.
    for (let frame = 1; frame <= 4; frame += 1) {
      const framed = parts.map((entry) =>
        entry.ref === "B2" ? { ...entry, y: entry.y + frame * 3 } : entry,
      );
      const during = buildCanvasWireGeometry(framed, wires, {
        previous: before,
        movedRefs: new Set(["B2"]),
      });
      expect(during.routes[1]).toEqual(buildCanvasWireGeometry(framed, wires).routes[1]);
      expect(during.routes[0]).toBe(before.routes[0]);
      expect(during.routes[2]).toBe(before.routes[2]);
    }
  });
});
