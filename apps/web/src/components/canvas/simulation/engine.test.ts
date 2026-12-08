import { describe, expect, it } from "vite-plus/test";

import { runOperatingPoint, runTransient } from "./engine";
import { symbolPins, type DesignPart } from "../sampleCircuit";

function twoPin(ref: string, symbol: string, value: string): DesignPart {
  return {
    ref,
    value,
    x: 0,
    y: 0,
    symbol,
    pins: [
      { name: "1", number: 1, x: 0, y: 2, facing: "up" },
      { name: "2", number: 2, x: 0, y: -2, facing: "down" },
    ],
  };
}

function libraryPart(ref: string, symbol: string, value: string): DesignPart {
  return { ref, value, x: 0, y: 0, symbol, pins: symbolPins(symbol) };
}

const ground: DesignPart = {
  ref: "GND1",
  value: "GND",
  x: 0,
  y: 0,
  symbol: "ground_up",
  pins: [{ name: "1", number: 1, x: 0, y: 0, facing: "down" }],
};

describe("runOperatingPoint", () => {
  it("solves a resistive divider", async () => {
    const point = await runOperatingPoint(
      [
        twoPin("V1", "battery_up", "5 V"),
        twoPin("R1", "resistor_up", "10 kΩ"),
        twoPin("R2", "resistor_up", "10 kΩ"),
        ground,
      ],
      [
        ["V1.1", "R1.1"],
        ["R1.2", "R2.1"],
        ["R2.2", "GND1.1"],
        ["V1.2", "GND1.1"],
      ],
    );

    expect(point.warnings).toEqual([]);
    expect(point.nodeVoltages["0"]).toBe(0);
    expect(point.nodeVoltages["N1"]).toBeCloseTo(5, 9);
    expect(point.nodeVoltages["N2"]).toBeCloseTo(2.5, 9);
    expect(point.elementCurrents["R1"]).toBeCloseTo(2.5e-4, 12);
    expect(point.elementCurrents["R2"]).toBeCloseTo(2.5e-4, 12);
    expect(point.elementCurrents["V1"]).toBeCloseTo(-2.5e-4, 12);
  });

  it("returns a warning instead of throwing when there is no ground", async () => {
    const point = await runOperatingPoint(
      [twoPin("V1", "battery_up", "5 V"), twoPin("R1", "resistor_up", "1 kΩ")],
      [
        ["V1.1", "R1.1"],
        ["V1.2", "R1.2"],
      ],
    );

    expect(point).toEqual({
      nodeVoltages: {},
      elementCurrents: {},
      warnings: ["No ground symbol: the operating point needs a 0 V reference."],
    });
  });

  it("reports currents for every branch, including sources and passives", async () => {
    const point = await runOperatingPoint(
      [
        twoPin("V1", "battery_up", "5 V"),
        twoPin("R1", "resistor_up", "1 kΩ"),
        twoPin("L1", "inductor_up", "1 mH"),
        twoPin("C1", "capacitor_up", "1 µF"),
        twoPin("I1", "current_source_up", "1 mA"),
        ground,
      ],
      [
        ["V1.1", "R1.1"],
        ["R1.2", "L1.1"],
        ["R1.2", "C1.1"],
        ["R1.2", "I1.1"],
        ["L1.2", "GND1.1"],
        ["C1.2", "GND1.1"],
        ["I1.2", "GND1.1"],
        ["V1.2", "GND1.1"],
      ],
    );

    expect(point.warnings).toEqual([]);
    expect(point.elementCurrents["R1"]).toBeCloseTo(5e-3, 12);
    expect(point.elementCurrents["L1"]).toBeCloseTo(4e-3, 12);
    expect(point.elementCurrents["C1"]).toBe(0);
    expect(point.elementCurrents["I1"]).toBeCloseTo(1e-3, 12);
    expect(point.elementCurrents["V1"]).toBeCloseTo(-5e-3, 12);
  });

  it("solves a diode in series with a resistor and reports its current", async () => {
    const point = await runOperatingPoint(
      [
        twoPin("V1", "battery_up", "5 V"),
        twoPin("R1", "resistor_up", "1 kΩ"),
        twoPin("D1", "diode_up", "1N4148"),
        ground,
      ],
      [
        ["V1.1", "R1.1"],
        ["R1.2", "D1.1"],
        ["D1.2", "GND1.1"],
        ["V1.2", "GND1.1"],
      ],
    );

    expect(point.warnings).toEqual([]);
    expect(point.nodeVoltages["N2"]).toBeGreaterThan(0.55);
    expect(point.nodeVoltages["N2"]).toBeLessThan(0.8);
    expect(point.elementCurrents["D1"]).toBeGreaterThan(1e-3);
    expect(point.elementCurrents["D1"]).toBeLessThan(10e-3);
    expect(point.elementCurrents["D1"]).toBeCloseTo(point.elementCurrents["R1"]!, 6);
  });

  it("gives an LED a higher forward drop than a plain diode", async () => {
    const wires: ReadonlyArray<readonly [string, string]> = [
      ["V1.1", "R1.1"],
      ["R1.2", "D1.1"],
      ["D1.2", "GND1.1"],
      ["V1.2", "GND1.1"],
    ];
    const diode = await runOperatingPoint(
      [
        twoPin("V1", "battery_up", "5 V"),
        twoPin("R1", "resistor_up", "1 kΩ"),
        twoPin("D1", "diode_up", "1N4148"),
        ground,
      ],
      wires,
    );
    const led = await runOperatingPoint(
      [
        twoPin("V1", "battery_up", "5 V"),
        twoPin("R1", "resistor_up", "1 kΩ"),
        twoPin("D1", "led_up", "red"),
        ground,
      ],
      wires,
    );

    expect(led.warnings).toEqual([]);
    expect(led.nodeVoltages["N2"]).toBeGreaterThan(diode.nodeVoltages["N2"]! + 1);
    expect(led.elementCurrents["D1"]).toBeGreaterThan(1e-3);
  });

  it("reports a transistor's collector current with current gain", async () => {
    const point = await runOperatingPoint(
      [
        twoPin("V1", "battery_up", "5 V"),
        twoPin("R1", "resistor_up", "100 kΩ"),
        twoPin("R2", "resistor_up", "100 Ω"),
        libraryPart("Q1", "npn_bipolar_transistor_up", "2N3904"),
        ground,
      ],
      [
        ["V1.1", "R1.1"],
        ["R1.2", "Q1.2"],
        ["V1.1", "R2.1"],
        ["R2.2", "Q1.1"],
        ["Q1.3", "GND1.1"],
        ["V1.2", "GND1.1"],
      ],
    );

    expect(point.warnings).toEqual([]);
    const baseCurrent = point.elementCurrents["R1"]!;
    const collectorCurrent = point.elementCurrents["Q1"]!;
    expect(baseCurrent).toBeGreaterThan(0);
    expect(collectorCurrent).toBeGreaterThan(baseCurrent * 50);
    expect(point.nodeVoltages["N3"]).toBeGreaterThan(3);
    expect(point.nodeVoltages["N3"]).toBeLessThan(5);
  });

  it("passes almost no current through a reverse-biased diode", async () => {
    const point = await runOperatingPoint(
      [
        twoPin("V1", "battery_up", "5 V"),
        twoPin("R1", "resistor_up", "1 kΩ"),
        twoPin("D1", "diode_up", "1N4148"),
        ground,
      ],
      [
        ["V1.1", "R1.1"],
        ["R1.2", "D1.2"],
        ["D1.1", "GND1.1"],
        ["V1.2", "GND1.1"],
      ],
    );

    expect(point.warnings).toEqual([]);
    expect(Math.abs(point.elementCurrents["D1"]!)).toBeLessThan(1e-6);
    expect(point.nodeVoltages["N2"]).toBeCloseTo(5, 3);
  });
});

describe("runTransient", () => {
  it("charges a capacitor instead of reporting a settled node", async () => {
    const transient = await runTransient(
      [
        twoPin("V1", "battery_up", "5 V"),
        twoPin("R1", "resistor_up", "1 kΩ"),
        twoPin("C1", "capacitor_up", "1 µF"),
        ground,
      ],
      [
        ["V1.1", "R1.1"],
        ["R1.2", "C1.1"],
        ["C1.2", "GND1.1"],
        ["V1.2", "C1.2"],
      ],
    );

    expect(transient.warnings).toEqual([]);
    expect(transient.time.length).toBeGreaterThan(2);
    // The source node sits at 5 V from the first sample; the capacitor node climbs to it.
    const charging = transient.traces.find(
      (entry) => entry.unit === "V" && Math.abs(entry.values[0] ?? 0) < 0.5,
    );
    expect(charging?.values.at(-1)).toBeCloseTo(5, 1);
  });
});
