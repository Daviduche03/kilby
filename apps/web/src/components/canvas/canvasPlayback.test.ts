import { describe, expect, it } from "vite-plus/test";

import {
  canvasPlaybackStep,
  canvasWireKey,
  coalesceCanvasPlaybackSteps,
  toLocalCanvasDocument,
} from "./canvasPlayback";

describe("canvasPlaybackStep", () => {
  it("draws a placed part and its pins", () => {
    const step = canvasPlaybackStep({
      type: "add",
      part: {
        ref: "U1",
        value: "TPS62130",
        symbol: "",
        x: 0,
        y: 0,
        pins: [{ name: "VIN", number: 1, x: -6, y: 0, facing: "left" }],
      },
    });
    expect(step.animation).toEqual({ kind: "part", key: "U1" });
    expect(step.actions).toEqual([
      {
        type: "place",
        part: {
          ref: "U1",
          value: "TPS62130",
          symbol: "",
          x: 0,
          y: 0,
          pins: [{ name: "VIN", number: 1, x: -6, y: 0, facing: "left" }],
        },
      },
    ]);
    expect(step.durationMs).toBeGreaterThan(200);
  });

  it("draws a wire between the two pins in a stable key", () => {
    const step = canvasPlaybackStep({ type: "connect", from: "U1.SW", to: "L1.1" });
    expect(step.actions).toEqual([{ type: "wire", from: "U1.SW", to: "L1.1" }]);
    expect(step.animation).toEqual({ kind: "wire", key: "L1.1|U1.SW" });
    expect(canvasWireKey("L1.1", "U1.SW")).toBe(canvasWireKey("U1.SW", "L1.1"));
  });

  it("carries a move on both axes and keeps rotation independent", () => {
    const step = canvasPlaybackStep({
      type: "update",
      ref: "R1",
      x: 5.08,
      y: 6.35,
      rotation: 90,
      value: "4.7 kΩ",
    });
    expect(step.actions).toEqual([
      { type: "move", ref: "R1", x: 5.08, y: 6.35 },
      { type: "setRotation", ref: "R1", rotation: 90 },
      { type: "setValue", ref: "R1", value: "4.7 kΩ" },
    ]);
  });

  it("clears the local document instead of drawing", () => {
    const step = canvasPlaybackStep({ type: "clear" });
    expect(step).toMatchObject({ actions: [], reset: true, durationMs: 0 });
  });

  it("converts server pin numbers for parts saved before numbering", () => {
    const document = toLocalCanvasDocument({
      revision: 1,
      parts: [
        {
          ref: "R1",
          value: "10 kΩ",
          symbol: "resistor_right",
          x: 0,
          y: 0,
          pins: [{ name: "1", x: -0.47, y: 0.04, facing: "left" }],
        },
      ],
      wires: [],
    });
    expect(document.parts[0]?.pins[0]).toMatchObject({ name: "1", number: 1 });
  });
});

describe("coalesceCanvasPlaybackSteps", () => {
  it("applies a batch of wires together while keeping each wire's draw animation", () => {
    const steps = [
      canvasPlaybackStep({ type: "connect", from: "U1.1", to: "R1.1" }),
      canvasPlaybackStep({ type: "connect", from: "R1.2", to: "D1.1" }),
      canvasPlaybackStep({ type: "connect", from: "D1.2", to: "GND.1" }),
    ];
    const [batch] = coalesceCanvasPlaybackSteps(steps);
    expect(batch?.actions).toHaveLength(3);
    expect(batch?.animation).toBeUndefined();
    expect(batch?.animations).toMatchObject([
      { animation: { key: "R1.1|U1.1" }, delayMs: 0 },
      { animation: { key: "D1.1|R1.2" }, delayMs: 70 },
      { animation: { key: "D1.2|GND.1" }, delayMs: 140 },
    ]);
  });

  it("keeps part batches separate from wire batches", () => {
    const steps = [
      canvasPlaybackStep({
        type: "add",
        part: {
          ref: "R1",
          value: "10 kΩ",
          symbol: "resistor_right",
          x: 0,
          y: 0,
          pins: [{ name: "1", number: 1, x: 0, y: 0, facing: "left" }],
        },
      }),
      canvasPlaybackStep({ type: "connect", from: "R1.1", to: "R1.1" }),
    ];
    expect(coalesceCanvasPlaybackSteps(steps)).toHaveLength(2);
  });
});
