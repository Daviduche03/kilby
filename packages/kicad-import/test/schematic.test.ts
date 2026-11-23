import { describe, expect, it } from "vite-plus/test";

import { parseKicadSch } from "../src/index.ts";
import { readFixture } from "./helpers.ts";

const schematic = parseKicadSch(readFixture("three-components.kicad_sch"));

describe("parseKicadSch", () => {
  it("reads the sheet header", () => {
    expect(schematic.version).toBe(20231120);
    expect(schematic.generator).toBe("eeschema");
    expect(schematic.paper).toBe("A4");
    expect(schematic.titleBlock).toEqual({
      title: "KiCad import fixture",
      date: "2026-02-14",
      revision: "A",
      comments: ["Hand-authored for @t3tools/kicad-import"],
    });
  });

  it("reads placed symbols, their properties, and their footprint", () => {
    expect(schematic.symbols.map((symbol) => symbol.reference)).toEqual(["R1", "C1", "R2"]);
    expect(schematic.symbols[0]).toMatchObject({
      libraryId: "Device:R",
      value: "10k",
      footprint: "Resistor_SMD:R_0805_2012Metric",
      manufacturerPartNumber: "RC0805FR-0710KL",
      at: { x: 127, y: 60.96, rotation: 0 },
    });
    expect(schematic.symbols[1]).toMatchObject({
      libraryId: "Device:C",
      value: "100n",
      footprint: "Capacitor_SMD:C_0805_2012Metric",
    });
  });

  it("takes the reference from instances when the property is missing", () => {
    const regulator = schematic.symbols[2];

    expect(regulator?.properties["Reference"]).toBeUndefined();
    expect(regulator).toMatchObject({ reference: "R2", value: "4k7" });
    expect(regulator?.footprint).toBeUndefined();
  });

  it("resolves symbol extents from lib_symbols", () => {
    expect(schematic.symbols[0]?.boundingBox).toEqual({
      minX: -1.016,
      minY: -3.81,
      maxX: 1.016,
      maxY: 3.81,
    });
    expect(schematic.symbols[1]?.boundingBox).toEqual({
      minX: -2.032,
      minY: -3.81,
      maxX: 2.032,
      maxY: 3.81,
    });
  });

  it("reads wires, junctions, no-connects, and labels", () => {
    expect(schematic.wires).toHaveLength(5);
    expect(schematic.wires[0]?.points).toEqual([
      { x: 127, y: 64.77 },
      { x: 127, y: 67.31 },
    ]);
    expect(schematic.junctions).toEqual([
      { at: { x: 127, y: 66.04 }, uuid: "22222222-2222-2222-2222-222222222201" },
    ]);
    expect(schematic.noConnects[0]?.at).toEqual({ x: 110, y: 57.15 });
    expect(schematic.labels.map((label) => [label.kind, label.text, label.at.rotation])).toEqual([
      ["label", "VOUT", 0],
      ["label", "GND", 270],
      ["global_label", "VCC", 90],
      ["global_label", "GND", 180],
    ]);
  });

  it("keeps unknown elements out of the model but reports them", () => {
    expect(schematic.diagnostics).toContain(
      'unsupported schematic element "future_schematic_note"',
    );
  });
});
