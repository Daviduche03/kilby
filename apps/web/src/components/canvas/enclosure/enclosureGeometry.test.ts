import { describe, expect, it } from "vite-plus/test";

import { buildEnclosure, encodeStl, estimateGrams } from "./enclosureGeometry";

const base = {
  boardWidth: 60,
  boardHeight: 40,
  boardThickness: 1.6,
  wall: 2,
  clearance: 1,
  floor: 2,
  height: 14,
};

describe("buildEnclosure", () => {
  it("wraps the board with the wall and clearance on every side", () => {
    const model = buildEnclosure(base);
    expect(model.outer.width).toBeCloseTo(60 + 2 + 4, 9);
    expect(model.outer.height).toBeCloseTo(40 + 2 + 4, 9);
    expect(model.outer.depth).toBeCloseTo(2 + 1.6 + 14, 9);
    expect(model.cavity.width).toBeCloseTo(model.outer.width - 4, 9);
    expect(model.boardZ).toBeCloseTo(3.6, 9);
  });

  it("emits a closed box per solid", () => {
    const model = buildEnclosure(base);
    // Floor plus four walls, twelve triangles each.
    expect(model.triangles).toHaveLength(60);
  });

  it("reports the material volume of the shell, not the whole block", () => {
    const model = buildEnclosure(base);
    const block = model.outer.width * model.outer.height * model.outer.depth;
    expect(model.volumeMm3).toBeGreaterThan(0);
    expect(model.volumeMm3).toBeLessThan(block / 2);
    // A 66 × 46 × 2 floor plus four 2 mm walls rising 15.6 mm.
    const expected = 66 * 46 * 2 + 2 * (2 * 46 * 15.6) + 2 * (62 * 2 * 15.6);
    expect(model.volumeMm3).toBeCloseTo(expected, 6);
  });

  it("falls back to printable dimensions instead of collapsing on bad input", () => {
    const model = buildEnclosure({ ...base, wall: 0, floor: Number.NaN, height: -4 });
    expect(model.outer.width).toBeGreaterThan(base.boardWidth);
    expect(model.outer.depth).toBeGreaterThan(0);
  });
});

describe("encodeStl", () => {
  it("writes a binary STL with one facet per triangle", () => {
    const model = buildEnclosure(base);
    const buffer = encodeStl(model.triangles);
    expect(buffer.byteLength).toBe(84 + model.triangles.length * 50);
    expect(new DataView(buffer).getUint32(80, true)).toBe(model.triangles.length);
  });
});

describe("estimateGrams", () => {
  it("turns cubic millimetres into PLA weight", () => {
    expect(estimateGrams(1000)).toBeCloseTo(1.24, 6);
  });
});
