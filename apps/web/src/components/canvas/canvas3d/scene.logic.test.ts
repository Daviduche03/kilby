import { describe, expect, it } from "vite-plus/test";

import { SAMPLE_SCENE, sceneFromCircuitJson } from "./scene";

describe("sceneFromCircuitJson", () => {
  it("falls back to the sample scene when nothing usable is present", () => {
    expect(sceneFromCircuitJson([])).toBe(SAMPLE_SCENE);
    expect(
      sceneFromCircuitJson([
        null,
        "pcb_board",
        { type: "source_component" },
        { type: "pcb_board" },
      ]),
    ).toBe(SAMPLE_SCENE);
  });

  it("keeps a board that has no components yet", () => {
    const scene = sceneFromCircuitJson([
      { type: "pcb_board", width: 20, height: 10, center: { x: 100, y: 50 } },
    ]);

    expect(scene.board).toEqual({ width: 20, height: 10, thickness: 1.6 });
    expect(scene.components).toEqual([]);
    expect(scene.holes).toEqual([]);
  });

  it("places components relative to the board centre and converts degrees to radians", () => {
    const scene = sceneFromCircuitJson([
      { type: "pcb_board", width: 20, height: 10, center: { x: 100, y: 50 } },
      {
        type: "pcb_component",
        ref: "U1",
        center: { x: 105, y: 48 },
        width: 4,
        height: 3,
        rotation: 90,
        layer: "bottom",
      },
    ]);

    expect(scene.components).toEqual([
      {
        ref: "U1",
        x: 5,
        y: -2,
        width: 4,
        height: 3,
        heightZ: 0.9,
        rotation: Math.PI / 2,
        side: "bottom",
      },
    ]);
  });

  it("reads hole radius from a diameter and skips unusable holes", () => {
    const scene = sceneFromCircuitJson([
      { type: "pcb_board", width: 20, height: 10, center: { x: 100, y: 50 } },
      { type: "pcb_hole", x: 101, y: 49, hole_diameter: 1.5 },
      { type: "pcb_hole", x: 101, radius: 0 },
      { type: "pcb_hole", y: 49, hole_diameter: 1 },
    ]);

    expect(scene.holes).toEqual([{ x: 1, y: -1, radius: 0.75 }]);
  });
});
