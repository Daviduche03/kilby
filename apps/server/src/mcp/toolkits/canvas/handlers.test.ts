import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";

import * as CanvasService from "../../../canvas/CanvasService.ts";
import * as HtmlRender from "../../../htmlRender/HtmlRender.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadsLayer } from "../../McpToolAccess.testkit.ts";
import * as CanvasHandlers from "./handlers.ts";
import { CanvasRenderToolkit, CanvasToolkit } from "./tools.ts";

const threadId = ThreadId.make("thread:canvas-tools");

const layer = Layer.mergeAll(
  Layer.succeed(McpInvocationContext.McpInvocationContext, {
    environmentId: EnvironmentId.make("environment:canvas-tools"),
    requestNamespace: "provider:canvas-tools",
    thread: {
      threadId,
      providerSessionId: "provider:canvas-tools",
      providerInstanceId: ProviderInstanceId.make("codex"),
    },
    client: undefined,
    capabilities: new Set(["orchestration" as const]),
    issuedAt: 0,
  }),
  liveThreadsLayer,
  CanvasService.layer,
).pipe(Layer.provideMerge(McpToolAccess.HandlersLayer.layer(CanvasHandlers.layer)));

it.effect("draws a circuit through the tools and reads the same document back", () =>
  Effect.gen(function* () {
    const toolkit = yield* CanvasToolkit;
    const call = <Name extends keyof typeof toolkit.tools>(
      name: Name,
      params: Parameters<typeof toolkit.handle<Name>>[1],
    ) =>
      toolkit.handle(name, params).pipe(
        Stream.unwrap,
        Stream.runCollect,
        Effect.map((parts) => parts.at(-1)?.result),
      );

    const added = (yield* call("canvas_add", {
      components: [
        { symbol: "resistor_right", ref: "R1", value: "10 kΩ", x: 0, y: 0 },
        {
          symbol: "",
          ref: "U1",
          value: "TPS62130",
          x: 30,
          y: 0,
          pins: ["VIN", "EN", "SW", "VOUT", "GND"],
        },
      ],
    })) as unknown as {
      parts: Array<{ ref: string; pins: string[] }>;
    };
    expect(added.parts).toMatchObject([
      { ref: "R1", pins: [{ key: "R1.1" }, { key: "R1.2" }] },
      {
        ref: "U1",
        pins: [
          { key: "U1.VIN" },
          { key: "U1.EN" },
          { key: "U1.SW" },
          { key: "U1.VOUT" },
          { key: "U1.GND" },
        ],
      },
    ]);

    expect(
      yield* call("canvas_wire", {
        connections: [
          { from: "R1.2", to: "U1.VIN" },
          { from: "R1.1", to: "U1.EN" },
        ],
      }),
    ).toEqual({
      added: 2,
      wires: [
        { from: "R1.2", to: "U1.VIN" },
        { from: "R1.1", to: "U1.EN" },
      ],
    });

    expect(yield* call("canvas_read", {})).toMatchObject({
      parts: [
        { ref: "R1", x: 0, y: 0, pins: [{ key: "R1.1" }, { key: "R1.2" }] },
        {
          ref: "U1",
          x: 30.48,
          y: 0,
          pins: [
            { key: "U1.VIN" },
            { key: "U1.EN" },
            { key: "U1.SW" },
            { key: "U1.VOUT" },
            { key: "U1.GND" },
          ],
        },
      ],
      wires: [
        { from: "R1.2", to: "U1.VIN" },
        { from: "R1.1", to: "U1.EN" },
      ],
    });

    expect(
      yield* call("canvas_update", {
        edits: [{ ref: "R1", rotation: 90, value: "4.7 kΩ" }],
        disconnect: [{ from: "R1.1", to: "U1.EN" }],
      }),
    ).toMatchObject({
      parts: [{ ref: "R1", rotation: 90, value: "4.7 kΩ" }, { ref: "U1" }],
      wires: [{ from: "R1.2", to: "U1.VIN" }],
    });

    const symbols = (yield* call("canvas_symbols", {
      query: "capacitor",
      limit: 3,
    })) as unknown as {
      symbols: Array<{ name: string; pins: string[] }>;
    };
    expect(symbols.symbols.length).toBeGreaterThan(0);
    expect(symbols.symbols[0]?.pins).toEqual(["1", "2"]);

    expect(yield* call("canvas_clear", {})).toEqual({ cleared: true });
    expect(yield* call("canvas_read", {})).toEqual({ parts: [], wires: [], nets: [] });
    expect(yield* call("canvas_clear", {})).toEqual({ cleared: false });
  }).pipe(Effect.provide(layer)),
);

it.effect("reads rotated pin geometry, semantic roles and union-found nets", () =>
  Effect.gen(function* () {
    const toolkit = yield* CanvasToolkit;
    const call = <Name extends keyof typeof toolkit.tools>(
      name: Name,
      params: Parameters<typeof toolkit.handle<Name>>[1],
    ) =>
      toolkit.handle(name, params).pipe(
        Stream.unwrap,
        Stream.runCollect,
        Effect.map((parts) => parts.at(-1)?.result),
      );

    yield* call("canvas_add", {
      components: [
        { symbol: "npn_bipolar_transistor_right", ref: "Q1", x: -12.7, y: 0 },
        { symbol: "resistor_right", ref: "R1", x: 12.7, y: 0 },
        { symbol: "ground_down", ref: "GND", x: -12.7, y: -25.4 },
      ],
    });
    yield* call("canvas_wire", {
      connections: [
        { from: "Q1.3", to: "R1.1" },
        { from: "Q1.2", to: "R1.2" },
        { from: "Q1.1", to: "GND.1" },
      ],
    });

    const read = (yield* call("canvas_read", {})) as unknown as {
      parts: Array<{
        ref: string;
        pins: Array<{
          key: string;
          name: string;
          number: number;
          offsetMm: { x: number; y: number };
          facing: string;
          role?: string;
        }>;
      }>;
      nets: Array<{ name: string; voltageTag?: string; pins: string[] }>;
    };
    const q1 = read.parts.find((part) => part.ref === "Q1")!;
    expect(q1.pins.map((pin) => pin.key)).toEqual(["Q1.1", "Q1.3", "Q1.2"]);
    expect(q1.pins.map((pin) => pin.role)).toEqual(["C", "E", "B"]);
    expect(q1.pins.map((pin) => pin.facing)).toEqual(["left", "right", "up"]);
    expect(q1.pins[0]?.offsetMm.x).toBeLessThan(0);
    expect(q1.pins[0]?.offsetMm.y).toBeLessThan(0);
    expect(read.parts.find((part) => part.ref === "R1")!.pins[0]?.role).toBeUndefined();
    expect(read.nets.find((net) => net.name === "0")).toEqual({
      name: "0",
      voltageTag: "GND",
      pins: ["GND.1", "Q1.1"],
    });
    expect(read.nets).toHaveLength(3);

    yield* call("canvas_update", { edits: [{ ref: "Q1", rotation: 90 }] });
    const rotated = (yield* call("canvas_read", {})) as unknown as typeof read;
    const rotatedPin = rotated.parts.find((part) => part.ref === "Q1")!.pins[0]!;
    expect(rotatedPin.offsetMm.x).toBeCloseTo(q1.pins[0]!.offsetMm.y, 1);
    expect(rotatedPin.offsetMm.y).toBeCloseTo(-q1.pins[0]!.offsetMm.x, 1);
    expect(rotatedPin.facing).toBe("up");
  }).pipe(Effect.provide(layer)),
);

it.effect("plans a two-part divider without junctions and leaves the sheet untouched", () =>
  Effect.gen(function* () {
    const toolkit = yield* CanvasToolkit;
    const call = <Name extends keyof typeof toolkit.tools>(
      name: Name,
      params: Parameters<typeof toolkit.handle<Name>>[1],
    ) =>
      toolkit.handle(name, params).pipe(
        Stream.unwrap,
        Stream.runCollect,
        Effect.map((parts) => parts.at(-1)?.result),
      );

    const components = [
      { symbol: "resistor_right", ref: "R1", x: -20, y: 0 },
      { symbol: "resistor_right", ref: "R2", x: 20, y: 0 },
    ];
    const connections = [
      { from: "R1.2", to: "R2.1" },
      { from: "R1.1", to: "R2.2" },
    ];

    const before = yield* call("canvas_read", {});
    const plan = (yield* call("canvas_plan", { components, connections })) as unknown as {
      wires: Array<{ from: string; to: string; segments: Array<unknown> }>;
      junctions: Array<unknown>;
      warnings: string[];
    };
    expect(plan.wires).toHaveLength(2);
    expect(plan.wires.every((wire) => wire.segments.length > 0)).toBe(true);
    expect(plan.junctions).toEqual([]);
    expect(plan.warnings).toEqual([]);
    expect(JSON.stringify(yield* call("canvas_read", {}))).toBe(JSON.stringify(before));

    yield* call("canvas_add", { components });
    yield* call("canvas_wire", { connections });
    const wired = (yield* call("canvas_read", {})) as unknown as { nets: Array<unknown> };
    expect(wired.nets).toHaveLength(2);
  }).pipe(Effect.provide(layer)),
);

it.effect("plans a label overlapping another part, and wires crossing on different nets", () =>
  Effect.gen(function* () {
    const toolkit = yield* CanvasToolkit;
    const call = <Name extends keyof typeof toolkit.tools>(
      name: Name,
      params: Parameters<typeof toolkit.handle<Name>>[1],
    ) =>
      toolkit.handle(name, params).pipe(
        Stream.unwrap,
        Stream.runCollect,
        Effect.map((parts) => parts.at(-1)?.result),
      );

    const overlap = (yield* call("canvas_plan", {
      components: [
        { symbol: "resistor_right", ref: "R1", x: 0, y: 0 },
        { symbol: "resistor_right", ref: "R2", x: 0, y: 6.35 },
      ],
    })) as unknown as {
      labels: Array<{ ref: string; text: string }>;
      collisions: Array<{ a: string; b: string }>;
    };
    expect(overlap.labels.map((label) => label.ref)).toEqual(["R1", "R2"]);
    expect(overlap.collisions).toContainEqual({ a: "R2", b: "label:R1" });

    const unevaluated = (yield* call("canvas_plan", {
      components: [{ symbol: "not_a_symbol" }, { symbol: "usbc", ref: "J1" }],
    })) as unknown as { warnings: string[] };
    expect(unevaluated.warnings).toEqual([
      "Unknown symbol not_a_symbol; that part was left out of the plan.",
      "J1 (usbc) has no pins, so no wire can reach it.",
    ]);

    const crossing = (yield* call("canvas_plan", {
      components: [
        { symbol: "", ref: "U1", x: -25, y: 0, pins: ["A", "B"] },
        { symbol: "", ref: "U2", x: 25, y: 0, pins: ["A", "B"] },
        { symbol: "capacitor_up", ref: "C1", x: 0, y: -15 },
        { symbol: "capacitor_up", ref: "C2", x: 0, y: 15 },
      ],
      connections: [
        { from: "U1.B", to: "U2.A", bend: { x: 0, y: 0 } },
        { from: "C1.2", to: "C2.1", bend: { x: 0, y: 0 } },
      ],
    })) as unknown as {
      crossings: Array<{ wireA: string; wireB: string; x: number; y: number }>;
    };
    expect(crossing.crossings).toContainEqual({
      wireA: "U1.B -> U2.A",
      wireB: "C1.2 -> C2.1",
      x: 0,
      y: 0,
    });
  }).pipe(Effect.provide(layer)),
);

it.effect("reports a bad tool input as an invalid request the model can fix", () =>
  Effect.gen(function* () {
    const toolkit = yield* CanvasToolkit;
    const result = yield* toolkit
      .handle("canvas_add", { components: [{ symbol: "not_a_symbol" }] })
      .pipe(
        Stream.unwrap,
        Stream.runCollect,
        Effect.map((parts) => parts.at(-1)?.result),
      );
    expect(result).toMatchObject({ code: "invalid_request" });
    expect(JSON.stringify(result)).toContain("canvas_symbols");
  }).pipe(Effect.provide(layer)),
);

const renderLayer = Layer.mergeAll(
  Layer.succeed(McpInvocationContext.McpInvocationContext, {
    environmentId: EnvironmentId.make("environment:canvas-tools"),
    requestNamespace: "provider:canvas-tools",
    thread: {
      threadId,
      providerSessionId: "provider:canvas-tools",
      providerInstanceId: ProviderInstanceId.make("codex"),
    },
    client: undefined,
    capabilities: new Set(["orchestration" as const]),
    issuedAt: 0,
  }),
  liveThreadsLayer,
  CanvasService.layer,
  Layer.mock(HtmlRender.HtmlRender)({
    preview: () =>
      Effect.succeed({
        png: "iVBORw0KGgo=",
        width: 1600,
        contentHeight: 1143,
        capturedHeight: 1143,
        consoleMessages: [],
      }),
  }),
).pipe(Layer.provideMerge(McpToolAccess.HandlersLayer.layer(CanvasHandlers.layerRender)));

it.effect("renders the canvas for the agent and reports layout warnings", () =>
  Effect.gen(function* () {
    const toolkit = yield* CanvasRenderToolkit;
    const result = (yield* toolkit.handle("canvas_render", {}).pipe(
      Stream.unwrap,
      Stream.runCollect,
      Effect.map((parts) => parts.at(-1)?.result),
    )) as unknown as {
      parts: number;
      wires: number;
      warnings: string[];
      screenshot: { data: string; width: number; height: number };
    };
    expect(result.parts).toBe(0);
    expect(result.warnings).toEqual([]);
    expect(result.screenshot).toMatchObject({ width: 1600, height: 1143 });
  }).pipe(Effect.provide(renderLayer)),
);
