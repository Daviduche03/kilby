import { describe, expect, it } from "vite-plus/test";

import { DEVICE_MODELS, extractNetlist, parseValue } from "./netlist";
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

function ground(ref: string): DesignPart {
  return {
    ref,
    value: "GND",
    x: 0,
    y: 0,
    symbol: "ground_up",
    pins: [{ name: "1", number: 1, x: 0, y: 0, facing: "down" }],
  };
}

describe("parseValue", () => {
  function expectValue(text: string, value: number, unit: string) {
    const parsed = parseValue(text);
    expect(parsed?.unit).toBe(unit);
    expect(parsed?.value).toBeCloseTo(value, 12);
  }

  it("reads the values the inspector writes", () => {
    expectValue("10 kΩ", 10_000, "Ω");
    expectValue("100 nF", 1e-7, "F");
    expectValue("4.7 uF", 4.7e-6, "F");
    expectValue("2.2 µH", 2.2e-6, "H");
    expectValue("5 V", 5, "V");
    expectValue("1 mA", 1e-3, "A");
  });

  it("keeps a unitless resistor value and matches units case-insensitively", () => {
    expect(parseValue("100k")).toEqual({ value: 100_000, unit: "" });
    expect(parseValue("470K")).toEqual({ value: 470_000, unit: "" });
    expect(parseValue("10 OHM")).toEqual({ value: 10, unit: "Ω" });
    expectValue("2.2uH", 2.2e-6, "H");
  });

  it("treats M as mega and m as milli", () => {
    expect(parseValue("1 MΩ")).toEqual({ value: 1e6, unit: "Ω" });
    expect(parseValue("1 mΩ")).toEqual({ value: 1e-3, unit: "Ω" });
  });

  it("rejects text it cannot read", () => {
    expect(parseValue("TPS62130")).toBeNull();
    expect(parseValue("1N4148")).toBeNull();
    expect(parseValue("red")).toBeNull();
    expect(parseValue("")).toBeNull();
  });
});

describe("extractNetlist supply helper", () => {
  const header: DesignPart = {
    ref: "J1",
    value: "",
    x: 0,
    y: 0,
    symbol: "pinheader_up",
    pins: [
      { name: "VCC", number: 1, x: 0, y: 2, facing: "up" },
      { name: "GND", number: 2, x: 0, y: -2, facing: "down" },
    ],
  };
  const resistor = twoPin("R1", "resistor_up", "1 kΩ");
  const gnd = ground("GND1");
  const wires: ReadonlyArray<readonly [string, string]> = [
    ["J1.VCC", "R1.1"],
    ["J1.GND", "GND1.1"],
    ["R1.2", "GND1.1"],
  ];

  it("turns a two-pin VCC/GND header into the requested supply", () => {
    const plain = extractNetlist([header, resistor, gnd], wires);
    expect(plain.elements.some((element) => element.ref === "VSUPPLY")).toBe(false);

    const supplied = extractNetlist([header, resistor, gnd], wires, { supplyVoltage: 5 });
    const source = supplied.elements.find((element) => element.ref === "VSUPPLY");
    expect(source).toMatchObject({ kind: "V", value: 5, unit: "V", b: "0" });
    expect(source?.a).toBeDefined();
    expect(source?.a).not.toBe("0");
  });

  it("references the supply to a header return pin the sheet left unconnected", () => {
    const supplied = extractNetlist(
      [header, resistor, gnd],
      [
        ["J1.VCC", "R1.1"],
        ["R1.2", "GND1.1"],
      ],
      {
        supplyVoltage: 5,
      },
    );
    const source = supplied.elements.find((element) => element.ref === "VSUPPLY");
    expect(source).toMatchObject({ kind: "V", value: 5, b: "0" });
    expect(supplied.nets.find((net) => net.isGround)?.pinKeys).toContain("J1.GND");
    expect(supplied.warnings).toContain(
      "J1.GND is not wired to ground; using it as the 0 V supply return.",
    );
  });
});

describe("extractNetlist", () => {
  const divider: DesignPart[] = [
    twoPin("V1", "battery_up", "5 V"),
    twoPin("R1", "resistor_up", "10 kΩ"),
    twoPin("R2", "resistor_up", "10 kΩ"),
    ground("GND1"),
  ];
  const dividerWires = [
    ["V1.1", "R1.1"],
    ["R1.2", "R2.1"],
    ["R2.2", "GND1.1"],
    ["V1.2", "GND1.1"],
  ] as const;

  it("builds one net per node and grounds the symbol's net", () => {
    const netlist = extractNetlist(divider, dividerWires);
    expect(netlist.warnings).toEqual([]);

    const groundNet = netlist.nets.find((net) => net.isGround);
    expect(groundNet?.name).toBe("0");
    expect(groundNet?.pinKeys.toSorted()).toEqual(["GND1.1", "R2.2", "V1.2"]);

    const mid = netlist.nets.find((net) => net.pinKeys.includes("R1.2"));
    expect(mid?.name).toBe("N2");
    expect(mid?.isGround).toBe(false);

    expect(netlist.elements).toEqual([
      { kind: "V", ref: "V1", a: "N1", b: "0", value: 5, unit: "V" },
      { kind: "R", ref: "R1", a: "N1", b: "N2", value: 10_000, unit: "Ω" },
      { kind: "R", ref: "R2", a: "N2", b: "0", value: 10_000, unit: "Ω" },
    ]);
  });

  it("merges pins joined by a wire into a single net", () => {
    const netlist = extractNetlist(divider, dividerWires);
    const input = netlist.nets.find((net) => net.pinKeys.includes("R1.1"));
    expect(input?.pinKeys.toSorted()).toEqual(["R1.1", "V1.1"]);
  });

  it("unifies separate ground symbols into the same reference net", () => {
    const netlist = extractNetlist(
      [
        twoPin("R1", "resistor_up", "10 kΩ"),
        twoPin("R2", "resistor_up", "10 kΩ"),
        ground("GND1"),
        ground("GND2"),
      ],
      [
        ["R1.1", "R2.1"],
        ["R1.2", "GND1.1"],
        ["R2.2", "GND2.1"],
      ],
    );

    expect(netlist.nets.filter((net) => net.isGround)).toHaveLength(1);
    expect(netlist.nets.find((net) => net.isGround)?.pinKeys.toSorted()).toEqual([
      "GND1.1",
      "GND2.1",
      "R1.2",
      "R2.2",
    ]);
    expect(netlist.warnings).toEqual([]);
  });

  it("warns when a subcircuit has no ground", () => {
    const netlist = extractNetlist(
      [twoPin("V1", "battery_up", "5 V"), twoPin("R1", "resistor_up", "1 kΩ")],
      [
        ["V1.1", "R1.1"],
        ["V1.2", "R1.2"],
      ],
    );

    expect(netlist.nets.every((net) => !net.isGround)).toBe(true);
    expect(netlist.warnings.some((warning) => /no ground symbol/i.test(warning))).toBe(true);
  });

  it("models a diode with the generic card and its polarity from the symbol labels", () => {
    const netlist = extractNetlist(
      [
        twoPin("V1", "battery_up", "5 V"),
        twoPin("R1", "resistor_up", "1 kΩ"),
        twoPin("D1", "diode_up", "1N4148"),
        ground("GND1"),
      ],
      [
        ["V1.1", "R1.1"],
        ["R1.2", "D1.1"],
        ["D1.2", "GND1.1"],
        ["V1.2", "GND1.1"],
      ],
    );

    expect(netlist.warnings).toEqual([]);
    expect(netlist.elements.find((element) => element.ref === "D1")).toEqual({
      kind: "D",
      ref: "D1",
      a: "N2",
      b: "0",
      value: 0,
      unit: "",
      model: "T3DIODE",
    });
  });

  it("uses the LED card for symbols whose name is an LED", () => {
    const netlist = extractNetlist(
      [twoPin("D1", "led_up", "red"), ground("GND1")],
      [
        ["D1.1", "GND1.1"],
        ["D1.2", "GND1.1"],
      ],
    );

    expect(netlist.warnings).toEqual([]);
    expect(netlist.elements[0]?.model).toBe("T3LED");
    expect(DEVICE_MODELS.T3LED.parameters).toContain("EG=2.4");
  });

  it("maps an NPN collector, base and emitter onto SPICE pin order", () => {
    const netlist = extractNetlist(
      [libraryPart("Q1", "npn_bipolar_transistor_up", "2N3904"), ground("GND1")],
      [["Q1.3", "GND1.1"]],
    );

    expect(netlist.warnings).toEqual([]);
    expect(netlist.elements[0]).toEqual({
      kind: "Q",
      ref: "Q1",
      a: "N1",
      b: "N2",
      c: "0",
      value: 0,
      unit: "",
      model: "T3NPN",
    });
  });

  it("maps a MOSFET drain, gate and source and uses the level-1 card", () => {
    const netlist = extractNetlist(
      [libraryPart("Q1", "n_channel_e_mosfet_transistor_vert", "2N7000"), ground("GND1")],
      [["Q1.2", "GND1.1"]],
    );

    expect(netlist.warnings).toEqual([]);
    expect(netlist.elements[0]).toEqual({
      kind: "M",
      ref: "Q1",
      a: "N1",
      b: "N2",
      c: "0",
      value: 0,
      unit: "",
      model: "T3NMOS",
    });
    expect(DEVICE_MODELS.T3PMOS.parameters).toContain("VTO=-2");
  });

  it("falls back to port order with a warning when pin labels name no roles", () => {
    const custom: DesignPart = {
      ref: "Q9",
      value: "2N3904",
      x: 0,
      y: 0,
      symbol: "npn_custom_transistor",
      pins: [
        { name: "1", number: 1, x: 0, y: 2, facing: "up" },
        { name: "2", number: 2, x: 0, y: 0, facing: "right" },
        { name: "3", number: 3, x: 0, y: -2, facing: "down" },
      ],
    };
    const netlist = extractNetlist([custom, ground("GND1")], [["Q9.2", "GND1.1"]]);

    expect(netlist.elements[0]?.kind).toBe("Q");
    expect(netlist.warnings).toContain(
      "Q9 (npn_custom_transistor) pin labels do not name collector/base/emitter; assumed pin order collector/emitter/base.",
    );
  });

  it("names every part it still cannot model instead of inventing one", () => {
    const netlist = extractNetlist(
      [twoPin("R1", "resistor_up", "1 kΩ"), twoPin("U1", "opamp_up", "LM358"), ground("GND1")],
      [
        ["R1.2", "GND1.1"],
        ["R1.1", "U1.1"],
        ["U1.2", "GND1.1"],
      ],
    );

    expect(netlist.elements.map((element) => element.ref)).toEqual(["R1"]);
    expect(netlist.warnings).toContain("U1 (opamp_up) has no DC model yet; skipped.");
  });

  it("skips a transistor whose required pins cannot be found", () => {
    const netlist = extractNetlist(
      [twoPin("Q1", "npn_bipolar_transistor_up", "2N3904"), ground("GND1")],
      [
        ["Q1.1", "GND1.1"],
        ["Q1.2", "GND1.1"],
      ],
    );

    expect(netlist.elements).toEqual([]);
    expect(netlist.warnings).toContain(
      "Q1 (npn_bipolar_transistor_up) needs 3 pins (collector, emitter, base); found 2; skipped.",
    );
  });

  it("skips a part whose value is not a number", () => {
    const netlist = extractNetlist(
      [twoPin("R1", "resistor_up", "ten k"), ground("GND1")],
      [
        ["R1.1", "GND1.1"],
        ["R1.2", "GND1.1"],
      ],
    );

    expect(netlist.elements).toEqual([]);
    expect(netlist.warnings.some((warning) => warning.includes("not a number"))).toBe(true);
  });
});
