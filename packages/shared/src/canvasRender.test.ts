import type { CanvasDocument } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  canvasDesignWarnings,
  canvasRenderPage,
  canvasRenderResult,
  renderCanvasSvg,
} from "./canvasRender.ts";

const document: CanvasDocument = {
  revision: 1,
  parts: [
    {
      ref: "BT1",
      value: "9 V",
      symbol: "battery",
      x: -20,
      y: 0,
      pins: [
        { name: "+", x: 0, y: 0, facing: "up" },
        { name: "-", x: 0, y: 0, facing: "down" },
      ],
    },
    {
      ref: "R1",
      value: "1 kΩ",
      symbol: "resistor_right",
      x: 0,
      y: 10,
      pins: [
        { name: "1", x: 0, y: 0, facing: "left" },
        { name: "2", x: 0, y: 0, facing: "right" },
      ],
    },
    {
      ref: "GND",
      value: "",
      symbol: "ground",
      x: 0,
      y: -10,
      pins: [{ name: "1", x: 0, y: 0, facing: "down" }],
    },
  ],
  wires: [
    { from: "BT1.+", to: "R1.1" },
    { from: "R1.2", to: "GND.1" },
  ],
};

describe("renderCanvasSvg", () => {
  it("draws every part and wire without invalid geometry", () => {
    const svg = renderCanvasSvg(document);
    expect(svg).toContain("<svg");
    // A library part is labelled with its value, so the drawing reads without the panel.
    expect(svg).toContain(">R1 1 kΩ<");
    expect(svg).toContain(">BT1 9 V<");
    expect(svg).toContain("stroke=");
    expect(svg).not.toContain("NaN");
    expect(svg).not.toContain("Infinity");
  });

  it("reports parts that leave the sheet or overlap", () => {
    const warnings = canvasDesignWarnings({
      ...document,
      parts: [
        document.parts[1]!,
        { ...document.parts[2]!, x: 0, y: 10 },
        { ...document.parts[1]!, ref: "R2", x: 0, y: 68 },
      ],
    });
    expect(warnings).toContain("R1 overlaps GND.");
    expect(warnings).toContain("R2 extends past the sheet edge.");
  });

  it("wraps the drawing in a page the renderer can screenshot", () => {
    const page = canvasRenderPage(renderCanvasSvg(document, { appearance: "light" }), "light");
    expect(page).toContain("<!doctype html>");
    expect(page).toContain("background:#ffffff");
  });

  it("anchors a ground rail to the circuit, not to the ground symbol", () => {
    const passive = (ref: string, x: number): CanvasDocument["parts"][number] => ({
      ref,
      value: "",
      symbol: "resistor_right",
      x,
      y: 0,
      pins: [
        { name: "1", x: -3, y: 0, facing: "left" },
        { name: "2", x: 3, y: 0, facing: "right" },
      ],
    });
    const circuit: CanvasDocument = {
      revision: 1,
      parts: [
        passive("R1", -25),
        passive("R2", 0),
        passive("R3", 25),
        {
          ref: "GND",
          value: "",
          symbol: "ground_up",
          x: 0,
          y: -40,
          pins: [{ name: "1", x: 0, y: 0, facing: "down" }],
        },
      ],
      wires: [
        { from: "R1.1", to: "GND.1" },
        { from: "R2.1", to: "GND.1" },
        { from: "R3.1", to: "GND.1" },
      ],
    };
    const { report } = canvasRenderResult(circuit);
    expect(report.buses).toHaveLength(1);
    expect(report.buses[0]).toMatchObject({ kind: "ground" });
    expect(report.buses[0]!.pins).toContain("GND.1");
    // The rail sits between the circuit and the symbol, not below the symbol.
    expect(report.buses[0]!.yMm).toBeGreaterThan(-40);
    expect(report.buses[0]!.yMm).toBeLessThan(0);
  });
});
