import { describe, expect, it } from "vite-plus/test";

import { boxPins, nextDesignator, searchSymbols, symbolMeta, symbolPins } from "./canvasSymbols.ts";

describe("symbolMeta", () => {
  it("treats a resistor as a small passive with a sensible value", () => {
    expect(symbolMeta("resistor_up")).toEqual({
      prefix: "R",
      value: "10 kΩ",
      sizeMm: 3.5,
      kind: "Passive",
    });
  });

  it("gives an op-amp a larger IC body", () => {
    const opamp = symbolMeta("opamp_with_power_down");
    expect(opamp).toMatchObject({ prefix: "U", value: "LM358", kind: "IC" });
    expect(opamp.sizeMm).toBeGreaterThan(symbolMeta("resistor_up").sizeMm);
  });

  it("applies family defaults regardless of orientation suffix", () => {
    expect(symbolMeta("capacitor_right").value).toBe("100 nF");
    expect(symbolMeta("inductor_down").value).toBe("10 µH");
    expect(symbolMeta("diode_left").value).toBe("1N4148");
    expect(symbolMeta("led_up").value).toBe("red");
    expect(symbolMeta("n_channel_e_mosfet_transistor_horz")).toMatchObject({
      prefix: "Q",
      value: "2N3904",
      kind: "Semiconductor",
    });
  });

  it("numbers from the first free designator", () => {
    expect(nextDesignator("resistor_up", new Set())).toBe("R1");
    expect(nextDesignator("resistor_up", new Set(["R1", "R2", "R4"]))).toBe("R3");
    expect(nextDesignator("capacitor_up", new Set(["C1", "C2"]))).toBe("C3");
  });

  it("keeps annotation symbols on a stable name", () => {
    expect(nextDesignator("ground_up", new Set())).toBe("GND");
    expect(nextDesignator("ground_down", new Set(["GND"]))).toBe("GND");
    expect(nextDesignator("vcc_left", new Set(["VCC"]))).toBe("VCC");
    expect(symbolMeta("ground_up").isAnnotation).toBe(true);
  });

  it("falls back to an IC box for blank or unknown symbols", () => {
    expect(symbolMeta("")).toMatchObject({ prefix: "U", sizeMm: 14, kind: "IC" });
  });
});

describe("canvas pins", () => {
  it("reads pin names and facings from the symbol library", () => {
    expect(symbolPins("resistor_right")).toEqual([
      { name: "1", number: 1, x: -0.47, y: 0.04, facing: "left" },
      { name: "2", number: 2, x: 0.47, y: 0.04, facing: "right" },
    ]);
  });

  it("reads a vertical battery's pins from its viewBox, not the raw sign", () => {
    expect(symbolPins("battery_vert").map((pin) => pin.facing)).toEqual(["up", "down"]);
  });

  it("lays generic box pins down both edges", () => {
    expect(boxPins(["VIN", "EN", "SW", "VOS", "PGND"])).toMatchObject([
      { name: "VIN", x: -6, facing: "left" },
      { name: "EN", x: -6, facing: "left" },
      { name: "SW", x: -6, facing: "left" },
      { name: "VOS", x: 6, facing: "right" },
      { name: "PGND", x: 6, facing: "right" },
    ]);
    expect(boxPins([]).map((pin) => pin.name)).toEqual(["1", "2"]);
    expect(boxPins(["A", "A", "B"]).map((pin) => pin.name)).toEqual(["A", "B"]);
  });

  it("keeps box pins on the drawing grid, spread with the box", () => {
    const rightYs = (sizeMm: number) =>
      boxPins(["A", "B", "C", "D"], sizeMm)
        .filter((pin) => pin.facing === "right")
        .map((pin) => pin.y);
    const span = (sizeMm: number) => {
      const ys = rightYs(sizeMm);
      return Math.max(...ys) - Math.min(...ys);
    };
    expect(span(24)).toBeGreaterThan(span(12));
    for (const y of rightYs(24)) {
      expect(y / 1.27).toBeCloseTo(Math.round(y / 1.27), 5);
      expect(Math.abs(y)).toBeLessThan(12);
    }
  });

  it("searches by name with the closest symbols first", () => {
    const names = searchSymbols("capacitor", 5).map(({ name }) => name);
    expect(names[0]).toContain("capacitor");
    expect(names.every((name) => name.includes("capacitor"))).toBe(true);
  });
});
