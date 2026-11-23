import { describe, expect, it } from "vite-plus/test";

import { parseKicadSym } from "../src/index.ts";
import { readFixture } from "./helpers.ts";

const library = parseKicadSym(readFixture("two-symbols.kicad_sym"));

describe("parseKicadSym", () => {
  it("reads both library symbols and their metadata", () => {
    expect(library.version).toBe(20231120);
    expect(library.generator).toBe("kicad_symbol_editor");
    expect(library.symbols.map((symbol) => symbol.name)).toEqual(["Device:R", "Device:C"]);
  });

  it("keeps quoted property values that contain parentheses", () => {
    const resistor = library.symbols[0];

    expect(resistor?.properties["Reference"]).toBe("R");
    expect(resistor?.properties["Description"]).toBe("Resistor (thick film), 1% tolerance");
    expect(resistor?.properties["Footprint"]).toBe("");
  });

  it("reads pins and computes the body extents", () => {
    const resistor = library.symbols[0];

    expect(resistor?.pins.map((pin) => pin.number)).toEqual(["1", "2"]);
    expect(resistor?.pins[0]).toMatchObject({ type: "passive", length: 1.27, hidden: false });
    expect(resistor?.boundingBox).toEqual({
      minX: -1.016,
      minY: -3.81,
      maxX: 1.016,
      maxY: 3.81,
    });
  });

  it("collects diagnostics instead of failing on unknown elements", () => {
    expect(library.diagnostics).toEqual([
      'unsupported symbol-library element "future_library_field"',
    ]);
  });
});
