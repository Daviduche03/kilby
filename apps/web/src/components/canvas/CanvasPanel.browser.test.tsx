import "~/index.css";

import { EnvironmentId, ThreadId } from "@kilby/contracts";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { buildCircuitJson, symbolPins } from "./sampleCircuit";

const canvasStream = vi.hoisted(() => ({
  feed: null as import("~/state/canvasFeed").CanvasFeed | null,
}));
vi.mock("~/state/canvas", () => ({
  useCanvasFeed: () => canvasStream.feed,
}));

import { CanvasPanel } from "./CanvasPanel";

const threadRef = {
  environmentId: EnvironmentId.make("environment:canvas-test"),
  threadId: ThreadId.make("thread:canvas-test"),
};

const panelElement = (
  codeSource?: { path: string; source: string } | null,
  circuitJson?: readonly import("circuit-json").AnyCircuitElement[] | null,
) => (
  <div
    style={{
      display: "flex",
      flexDirection: "column",
      height: "100%",
      width: "100%",
      minHeight: 0,
    }}
  >
    <CanvasPanel
      visible
      workspaceRoot=""
      threadRef={threadRef}
      {...(codeSource === undefined ? {} : { codeSource })}
      {...(circuitJson === undefined ? {} : { circuitJson })}
    />
  </div>
);

const renderPanel = (
  codeSource?: { path: string; source: string } | null,
  circuitJson?: readonly import("circuit-json").AnyCircuitElement[] | null,
) => {
  const container = document.createElement("div");
  container.style.width = "1000px";
  container.style.height = "800px";
  container.style.display = "flex";
  container.style.flexDirection = "column";
  return render(panelElement(codeSource, circuitJson), { container });
};

const parts = [
  {
    ref: "R1",
    value: "10 kΩ",
    symbol: "resistor_right",
    x: -12.7,
    y: 0,
    pins: [
      { name: "1", number: 1, x: -0.47, y: 0.04, facing: "left" as const },
      { name: "2", number: 2, x: 0.47, y: 0.04, facing: "right" as const },
    ],
  },
  {
    ref: "C1",
    value: "100 nF",
    symbol: "capacitor_up",
    x: 12.7,
    y: 0,
    pins: [
      { name: "1", number: 1, x: 0, y: -0.5, facing: "down" as const },
      { name: "2", number: 2, x: 0, y: 0.5, facing: "up" as const },
    ],
  },
];

const snapshot: import("~/state/canvasFeed").CanvasFeed = {
  generation: 1,
  base: { revision: 0, parts: [], wires: [] },
  operations: [],
};

const operations: import("~/state/canvasFeed").CanvasFeed = {
  generation: 1,
  base: { revision: 0, parts: [], wires: [] },
  operations: [
    { type: "add", part: parts[0]! },
    { type: "add", part: parts[1]! },
    { type: "connect", from: "R1.2", to: "C1.1" },
  ],
};

const setup = () => {
  canvasStream.feed = null;
};

const agentParts = [
  {
    ref: "BT1",
    value: "9 V",
    symbol: "battery_vert",
    x: -27.94,
    y: 0,
    pins: [
      { name: "1", number: 1, x: 0, y: -1.5, facing: "up" as const },
      { name: "2", number: 2, x: 0, y: 1.5, facing: "down" as const },
    ],
  },
  {
    ref: "R1",
    value: "330 Ω",
    symbol: "resistor_right",
    x: 0,
    y: 20.32,
    pins: [
      { name: "1", number: 1, x: -0.47, y: 0.04, facing: "left" as const },
      { name: "2", number: 2, x: 0.47, y: 0.04, facing: "right" as const },
    ],
  },
  {
    ref: "D1",
    value: "red",
    symbol: "led_down",
    x: 27.94,
    y: 0,
    pins: [
      { name: "1", number: 1, x: 0, y: -1, facing: "up" as const },
      { name: "2", number: 2, x: 0, y: 1, facing: "down" as const },
    ],
  },
];

it("shows evaluation progress instead of an empty viewer while the circuit file runs", async () => {
  setup();
  await using screen = await renderPanel({
    path: "index.circuit.tsx",
    source: 'export default () => <board width="10mm" height="10mm" />',
  });
  await vi.waitFor(() => {
    expect(screen.container.textContent).toContain("Evaluating circuit…");
  });
  expect(screen.container.querySelector("[data-runframe-view]")).toBeNull();
  expect(screen.container.textContent).not.toContain("No circuit file yet.");
});

it("renders evaluated Circuit JSON through the tscircuit viewer", async () => {
  setup();
  const circuitJson = buildCircuitJson(
    agentParts,
    [
      ["R1.2", "D1.1"],
      ["D1.2", "R1.1"],
    ],
    { includeSampleNets: false },
  );
  await using screen = await renderPanel(
    { path: "index.circuit.tsx", source: "code" },
    circuitJson,
  );
  await vi.waitFor(() => {
    expect(screen.container.querySelector("svg")).not.toBeNull();
  });
  expect(screen.container.textContent).toContain("Circuit layout");
});

describe("CanvasPanel agent playback", () => {
  it("draws a shared VCC net as one bus with taps, not pairwise runs to the power pin", async () => {
    setup();
    const symbols = [
      ["BT1", "battery_vert", -40, 0],
      ["R1", "resistor_down", -20, 18],
      ["R2", "resistor_down", 0, 18],
      ["R3", "resistor_down", 20, 18],
      ["R4", "resistor_down", 40, 18],
      ["VCC", "vcc_down", 0, 40],
    ] as const;
    const parts = symbols.map(([ref, symbol, x, y]) => ({
      ref,
      symbol,
      value: "",
      x,
      y,
      pins: symbolPins(symbol),
    }));
    canvasStream.feed = {
      generation: 1,
      base: {
        revision: 1,
        parts,
        wires: [
          { from: "BT1.1", to: "VCC.1" },
          { from: "R1.1", to: "VCC.1" },
          { from: "R2.1", to: "VCC.1" },
          { from: "R3.1", to: "VCC.1" },
          { from: "R4.1", to: "VCC.1" },
        ],
      },
      operations: [],
    };
    await using screen = await renderPanel();
    await screen.getByRole("button", { name: "Open hand-drawn sketch" }).click();
    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-part="VCC"]')).toBeTruthy();
    });
    const bus = screen.container.querySelectorAll("line.canvas-power-bus");
    expect(bus.length).toBeGreaterThan(1);
    expect(new Set([...bus].map((line) => line.getAttribute("y1"))).size).toBe(1);
    expect(new Set([...bus].map((line) => line.getAttribute("y2"))).size).toBe(1);
  });

  it("opens fitted to a design that the agent already drew", async () => {
    setup();
    canvasStream.feed = {
      generation: 1,
      base: {
        revision: 2,
        parts: agentParts,
        wires: [
          { from: "BT1.1", to: "R1.1" },
          { from: "R1.2", to: "D1.1" },
          { from: "D1.2", to: "BT1.2" },
        ],
      },
      operations: [],
    };
    await using screen = await renderPanel();
    await screen.getByRole("button", { name: "Open hand-drawn sketch" }).click();
    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-part="R1"]')).toBeTruthy();
    });
    await vi.waitFor(() => {
      const part = screen.container.querySelector('[data-part="R1"]')!.getBoundingClientRect();
      const stage = screen.container.querySelector("[data-canvas-stage]")!.getBoundingClientRect();
      expect(part.width).toBeGreaterThan(0);
      expect(part.left).toBeGreaterThan(stage.left);
      expect(part.right).toBeLessThan(stage.right);
      expect(part.top).toBeGreaterThan(stage.top);
      expect(part.bottom).toBeLessThan(stage.bottom);
    });
  });

  it("drags a part on a large sheet without redrawing the rest of it", async () => {
    setup();
    // A chain long enough that a full reroute per pointer frame is visible work.
    const chain = Array.from({ length: 24 }, (_, index) => ({
      ref: `R${index}`,
      symbol: "resistor_down",
      value: "10k",
      x: -60 + index * 5,
      y: 0,
      pins: symbolPins("resistor_down"),
    }));
    const chainWires = chain.slice(0, -1).map((entry, index) => ({
      from: `${entry.ref}.2`,
      to: `R${index + 1}.1`,
    }));
    canvasStream.feed = {
      generation: 1,
      base: { revision: 3, parts: chain, wires: chainWires },
      operations: [],
    };
    await using screen = await renderPanel();
    await screen.getByRole("button", { name: "Open hand-drawn sketch" }).click();
    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-part="R12"]')).toBeTruthy();
      expect(screen.container.querySelectorAll("line").length).toBeGreaterThan(12);
    });

    const wireKeys = () =>
      [...screen.container.querySelectorAll("line")].map((line) =>
        ["x1", "y1", "x2", "y2"].map((name) => line.getAttribute(name)).join(","),
      );
    const before = wireKeys();
    const part = screen.container.querySelector('[data-part="R12"]')!;
    const rect = part.getBoundingClientRect();
    const startX = rect.left + rect.width / 2;
    const startY = rect.top + rect.height / 2;
    part.dispatchEvent(
      new PointerEvent("pointerdown", {
        clientX: startX,
        clientY: startY,
        bubbles: true,
        pointerId: 1,
        isPrimary: true,
      }),
    );
    const moveFrame = async (dx: number, dy: number) => {
      window.dispatchEvent(
        new PointerEvent("pointermove", {
          clientX: startX + dx,
          clientY: startY + dy,
          bubbles: true,
          pointerId: 1,
          isPrimary: true,
        }),
      );
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    };
    const started = performance.now();
    await moveFrame(12, 9);
    const frameMs = performance.now() - started;
    await vi.waitFor(() => {
      const moved = screen.container.querySelector('[data-part="R12"]')!.getBoundingClientRect();
      expect(moved.left).toBeGreaterThan(rect.left + 2);
    });

    const during = wireKeys();
    const changed = new Set(during.filter((key) => !new Set(before).has(key))).size;
    // The links at the dragged part follow its pin; the rest of the sheet keeps its drawing.
    expect(changed).toBeGreaterThan(0);
    expect(changed).toBeLessThanOrEqual(12);

    window.dispatchEvent(
      new PointerEvent("pointerup", {
        clientX: startX + 12,
        clientY: startY + 9,
        bubbles: true,
        pointerId: 1,
        isPrimary: true,
      }),
    );
    await vi.waitFor(() => {
      const dropped = wireKeys();
      expect(dropped.length).toBeGreaterThan(0);
      expect(dropped.every((key) => !key.includes("NaN"))).toBe(true);
    });
    // One pointer frame's full cost: the frame itself, not a reroute of the whole sheet.
    expect(frameMs).toBeLessThan(150);
    console.info(`drag frame ${frameMs.toFixed(1)}ms, ${changed} of ${before.length} lines redrawn`);
  });

  it("draws a snapshot in when the panel opens mid-design", async () => {
    setup();
    canvasStream.feed = {
      generation: 1,
      base: { revision: 2, parts, wires: [{ from: "R1.2", to: "C1.1" }] },
      operations: [],
    };
    await using screen = await renderPanel();
    await screen.getByRole("button", { name: "Open hand-drawn sketch" }).click();
    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-part="R1"] .canvas-part-draw')).toBeTruthy();
    });
    expect(screen.container.querySelector("line.canvas-wire-draw")).toBeTruthy();
  });

  it("draws parts and wires as their operations play, in order", async () => {
    setup();
    await using screen = await renderPanel();
    await screen.getByRole("button", { name: "Open hand-drawn sketch" }).click();
    await screen.rerender(panelElement());

    canvasStream.feed = snapshot;
    await screen.rerender(panelElement());
    canvasStream.feed = operations;
    await screen.rerender(panelElement());

    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-part="R1"]')).toBeTruthy();
    });
    expect(screen.container.querySelector('[data-part="R1"] .canvas-part-draw')).toBeTruthy();
    await vi.waitFor(() => {
      expect(screen.container.querySelector('[data-part="C1"]')).toBeTruthy();
    });
    await vi.waitFor(() => {
      expect(screen.container.querySelector("line.canvas-wire-draw")).toBeTruthy();
    });

    await vi.waitFor(() => {
      expect(screen.container.querySelector("line.canvas-wire-draw")).toBeNull();
    });
  });
});
