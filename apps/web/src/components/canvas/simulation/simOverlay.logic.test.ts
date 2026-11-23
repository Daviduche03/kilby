import { describe, expect, it } from "vite-plus/test";

import type { DesignPart } from "../sampleCircuit";
import { extractNetlist } from "./netlist";
import { flowsForWires, tagsForNodes } from "./simOverlay.logic";

function twoPin(ref: string, x = 0, y = 0): DesignPart {
  return {
    ref,
    value: "",
    x,
    y,
    symbol: "",
    pins: [
      { name: "1", number: 1, x: 0, y: 2, facing: "up" },
      { name: "2", number: 2, x: 0, y: -2, facing: "down" },
    ],
  };
}

function singlePin(ref: string, name: string, x: number, y: number): DesignPart {
  return {
    ref,
    value: "",
    x,
    y,
    symbol: "",
    pins: [{ name, number: 1, x: 0, y: 0, facing: "up" }],
  };
}

describe("flowsForWires", () => {
  it("carries an element's current along a wire across its own pins, reversed at pin 0", () => {
    const parts = [twoPin("R1")];
    const flows = flowsForWires(
      parts,
      [
        ["R1.1", "R1.2"],
        ["R1.2", "R1.1"],
      ],
      { R1: 2e-4 },
    );

    expect(flows).toEqual([
      { wireIndex: 0, amps: -2e-4 },
      { wireIndex: 1, amps: 2e-4 },
    ]);
  });

  it("uses the element terminal at an end and maps its pin to the wire direction", () => {
    const flows = flowsForWires(
      [twoPin("V1"), twoPin("R1", 10), twoPin("R2", 20)],
      [
        ["V1.1", "R1.1"],
        ["R1.2", "R2.1"],
      ],
      { V1: -2.5e-4, R1: 2.5e-4 },
    );

    expect(flows).toEqual([
      { wireIndex: 0, amps: 2.5e-4 },
      { wireIndex: 1, amps: 2.5e-4 },
    ]);
  });

  it("inherits the nearest element's current on a net branch", () => {
    const flows = flowsForWires(
      [twoPin("R1"), singlePin("U1", "A", 10, 0), singlePin("U2", "A", 20, 0)],
      [
        ["R1.2", "U1.A"],
        ["U1.A", "U2.A"],
      ],
      { R1: 1e-3 },
    );

    expect(flows).toEqual([
      { wireIndex: 0, amps: 1e-3 },
      { wireIndex: 1, amps: 1e-3 },
    ]);
  });

  it("omits a net with no solved element rather than guessing", () => {
    const parts = [singlePin("U1", "A", 0, 0), singlePin("U2", "A", 10, 0)];
    expect(flowsForWires(parts, [["U1.A", "U2.A"]], {})).toEqual([]);
    expect(flowsForWires(parts, [["U1.A", "U2.A"]], { U1: 1e-3 })).toEqual([]);
  });

  it("ignores non-finite and zero currents", () => {
    const parts = [twoPin("R1"), twoPin("R2", 10)];
    expect(flowsForWires(parts, [["R1.1", "R2.1"]], { R1: Number.NaN })).toEqual([]);
    expect(flowsForWires(parts, [["R1.1", "R2.1"]], { R1: 0 })).toEqual([]);
  });
});

describe("tagsForNodes", () => {
  it("sits at the pins' midpoint nudged three millimetres up", () => {
    const parts = [twoPin("R1"), twoPin("R2", 10)];
    const wires = [
      ["R1.1", "R2.1"],
      ["R1.2", "R2.2"],
    ] as const;
    const netlist = extractNetlist(parts, wires);
    const top = netlist.nets.find((net) => net.pinKeys.includes("R1.1"))!;

    const tags = tagsForNodes(parts, wires, { [top.name]: 5 });

    expect(tags).toHaveLength(1);
    expect(tags[0]).toMatchObject({ net: top.name, volts: 5 });
    // Anchored on the middle of the net's wire rather than the part centroid, so it clears the
    // symbol, then nudged clear of the wire itself.
    expect(tags[0]!.x).toBeCloseTo(5, 9);
    expect(tags[0]!.y).toBeCloseTo(4, 9);
  });

  it("skips nets the operating point did not report", () => {
    const parts = [twoPin("R1"), twoPin("R2", 10)];
    const wires = [
      ["R1.1", "R2.1"],
      ["R1.2", "R2.2"],
    ] as const;

    expect(tagsForNodes(parts, wires, {})).toEqual([]);
  });
});
