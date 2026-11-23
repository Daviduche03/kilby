import { describe, expect, it } from "vite-plus/test";

import { parseKicadPcb } from "../src/index.ts";
import { readFixture } from "./helpers.ts";

const board = parseKicadPcb(readFixture("two-components.kicad_pcb"));

describe("parseKicadPcb", () => {
  it("reads the header, layers, and nets", () => {
    expect(board.version).toBe(20240108);
    expect(board.generator).toBe("pcbnew");
    expect(board.thickness).toBe(1.6);
    expect(board.layers.map((layer) => layer.name)).toEqual([
      "F.Cu",
      "B.Cu",
      "B.SilkS",
      "F.SilkS",
      "Edge.Cuts",
    ]);
    expect(board.nets).toEqual([
      { code: 0, name: "" },
      { code: 1, name: "GND" },
      { code: 2, name: "VCC" },
    ]);
  });

  it("reads footprints, pads, and their board extents", () => {
    expect(board.footprints.map((footprint) => footprint.reference)).toEqual(["R1", "C1"]);
    expect(board.footprints[0]).toMatchObject({
      libraryLink: "Resistor_SMD:R_0805_2012Metric",
      value: "10k",
      manufacturerPartNumber: "RC0805FR-0710KL",
      layer: "F.Cu",
      at: { x: 100, y: 100, rotation: 90 },
    });
    expect(board.footprints[0]?.pads.map((pad) => pad.net)).toEqual(["VCC", "GND"]);
    expect(board.footprints[1]?.layer).toBe("B.Cu");

    const rotated = board.footprints[0]?.boundingBox;
    expect(rotated?.minX).toBeCloseTo(99.1);
    expect(rotated?.minY).toBeCloseTo(98.4);
    expect(rotated?.maxX).toBeCloseTo(100.9);
    expect(rotated?.maxY).toBeCloseTo(101.6);
  });

  it("reads tracks and vias", () => {
    expect(board.segments).toHaveLength(1);
    expect(board.segments[0]).toMatchObject({ layer: "F.Cu", width: 0.25, net: "VCC" });
    expect(board.vias).toHaveLength(1);
    expect(board.vias[0]).toMatchObject({ size: 0.8, drill: 0.4, layers: ["F.Cu", "B.Cu"] });
  });

  it("computes the outline from Edge.Cuts", () => {
    expect(board.edgeCutsBounds).toEqual({ minX: 95, minY: 95, maxX: 115, maxY: 105 });
  });

  it("reports unknown elements and unmapped tracks", () => {
    expect(board.diagnostics).toContain('unsupported board element "future_board_rule"');
    expect(board.diagnostics).toContain(
      "board tracks and vias are parsed but not mapped to Circuit JSON",
    );
  });

  it("falls back to fp_text for legacy footprints", () => {
    const legacy = parseKicadPcb(`(kicad_pcb (version 20211014) (generator pcbnew)
      (layers (0 F.Cu signal) (31 B.Cu signal))
      (module "Legacy:Part" (layer F.Cu) (at 10 10)
        (fp_text reference "R9" (at 0 0) (layer F.SilkS) (effects (font (size 1 1))))
        (fp_text value "1k" (at 0 2) (layer F.Fab) (effects (font (size 1 1))))
        (pad 1 thru_hole circle (at 0 0) (size 1 1) (drill 0.5) (layers *.Cu *.Mask))))`);

    expect(legacy.footprints[0]).toMatchObject({ reference: "R9", value: "1k", layer: "F.Cu" });
    expect(legacy.footprints[0]?.boundingBox).toEqual({
      minX: 9.5,
      minY: 9.5,
      maxX: 10.5,
      maxY: 10.5,
    });
    expect(legacy.edgeCutsBounds).toBeUndefined();
    expect(legacy.diagnostics).toContain("no Edge.Cuts geometry; the board outline is unknown");
  });
});
