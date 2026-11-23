import { CanvasConnection, CanvasRotation, OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as CanvasService from "../../../canvas/CanvasService.ts";
import * as HtmlRender from "../../../htmlRender/HtmlRender.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const SKETCH_ONLY =
  "Sketch mode only: this edits the hand-drawn Canvas, not the project's tscircuit code. For a real circuit, edit index.circuit.tsx with the tscircuit skill. ";
const COORDINATES =
  "Positions are millimetres on a 140 × 100 mm sheet centred at (0, 0), with +Y up and a 1.27 mm grid. Omit x and y to place parts in reading order.";

const ComponentInput = Schema.Struct({
  symbol: Schema.optionalKey(
    Schema.String.check(Schema.isMaxLength(80)).annotate({
      description:
        "Library symbol name from canvas_symbols, such as resistor_right or capacitor_up. Omit to draw a generic IC box.",
    }),
  ),
  ref: Schema.optionalKey(
    Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(16)).annotate({
      description: "Designator such as U1 or R3. Assigned from the symbol family when omitted.",
    }),
  ),
  value: Schema.optionalKey(
    Schema.String.check(Schema.isMaxLength(80)).annotate({
      description: "Value or part number, such as 10 kΩ, 100 nF or TPS62130.",
    }),
  ),
  x: Schema.optionalKey(Schema.Number).annotate({
    description: "Centre position in millimetres. Omit to lay parts out in reading order.",
  }),
  y: Schema.optionalKey(Schema.Number).annotate({
    description: "Centre position in millimetres. Omit to lay parts out in reading order.",
  }),
  rotation: Schema.optionalKey(CanvasRotation),
  sizeMm: Schema.optionalKey(Schema.Number).annotate({
    description:
      "Drawn size in millimetres. Defaults to the symbol's own size. Set it on a generic IC box so its pins and label have room.",
  }),
  pins: Schema.optionalKey(
    Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(24))).annotate({
      description:
        "Pin names for a generic IC box, in drawing order, such as VIN, EN, SW, VOUT, GND. Ignored for library symbols, which bring their own pins.",
    }),
  ),
});

const Components = Schema.Array(ComponentInput).check(Schema.isMaxLength(50));

const CanvasReadPinSchema = Schema.Struct({
  key: Schema.String.annotate({ description: "Wiring key such as Q1.3, for use in wires." }),
  name: Schema.String,
  number: Schema.Int,
  offsetMm: Schema.Struct({ x: Schema.Number, y: Schema.Number }).annotate({
    description:
      "Pin position in millimetres relative to the part centre, with the part's rotation applied.",
  }),
  facing: Schema.Literals(["up", "down", "left", "right"]).annotate({
    description: "Side of the part the pin leaves from, after rotation.",
  }),
  role: Schema.optionalKey(
    Schema.Literals(["C", "B", "E", "D", "G", "S", "A", "K"]).annotate({
      description:
        "Semantic pin alias when the symbol family defines one: collector/base/emitter, drain/gate/source, or anode/cathode.",
    }),
  ),
});

const CompactPartSchema = Schema.Struct({
  ref: Schema.String,
  value: Schema.String,
  symbol: Schema.String,
  x: Schema.Number,
  y: Schema.Number,
  rotation: Schema.optionalKey(CanvasRotation),
  sizeMm: Schema.optionalKey(Schema.Number),
  pins: Schema.Array(CanvasReadPinSchema),
});
export type CompactPart = typeof CompactPartSchema.Type;

const CanvasNetSchema = Schema.Struct({
  name: Schema.String.annotate({
    description:
      "Net name. Ground is always 0; rails use their value such as VCC; others are N1, N2…",
  }),
  voltageTag: Schema.optionalKey(Schema.String),
  pins: Schema.Array(Schema.String),
});

const CompactDesignSchema = Schema.Struct({
  parts: Schema.Array(CompactPartSchema),
  wires: Schema.Array(CanvasConnection),
  nets: Schema.Array(CanvasNetSchema),
});
export type CompactDesign = typeof CompactDesignSchema.Type;

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    CanvasService.CanvasService,
  ],
};

const CanvasReadTool = Tool.make("canvas_read", {
  ...shared,
  description: `Read the circuit currently drawn in this thread's Canvas: each part's ref, value, symbol, position and rotation, every pin keyed with its offset in millimetres, facing and semantic role, the wires between pins, and the net list. Pins are what canvas_wire connects, so use the pin key rather than guessing a pin name; the net list is already union-found, so check topology from it instead of re-deriving it from the wires. Ground is net 0. ${COORDINATES}`,
  parameters: Schema.Struct({}),
  success: CompactDesignSchema,
})
  .annotate(Tool.Title, "Read the circuit canvas")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const CanvasPlanTool = Tool.make("canvas_plan", {
  ...shared,
  description: `Dry-run a circuit change without drawing it. Pass the parts and wires you intend to add; nothing on the Canvas changes. Returns the orthogonal route each wire would take in sheet millimetres, estimated label boxes, label/part and label/label collisions, crossings between wires on different nets, junctions where three or more wire ends meet, and warnings for anything it could not evaluate. Check this before canvas_add and canvas_wire so you fix bad placement and mis-wiring before the user sees it. ${COORDINATES}`,
  parameters: Schema.Struct({
    components: Schema.optionalKey(Components).annotate({
      description:
        "Parts to add in the plan. Same fields as canvas_add; refs are assigned the same way.",
    }),
    connections: Schema.optionalKey(
      Schema.Array(CanvasConnection).check(Schema.isMaxLength(100)),
    ).annotate({
      description:
        "Wires to add in the plan, using REF.PIN keys. They may reference parts proposed above.",
    }),
  }),
  success: Schema.Struct({
    wires: Schema.Array(
      Schema.Struct({
        from: Schema.String,
        to: Schema.String,
        segments: Schema.Array(
          Schema.Struct({
            x1: Schema.Number,
            y1: Schema.Number,
            x2: Schema.Number,
            y2: Schema.Number,
          }),
        ),
      }),
    ),
    labels: Schema.Array(
      Schema.Struct({
        ref: Schema.String,
        text: Schema.String,
        x: Schema.Number,
        y: Schema.Number,
        widthMm: Schema.Number,
        heightMm: Schema.Number,
      }),
    ),
    collisions: Schema.Array(Schema.Struct({ a: Schema.String, b: Schema.String })),
    crossings: Schema.Array(
      Schema.Struct({
        wireA: Schema.String,
        wireB: Schema.String,
        x: Schema.Number,
        y: Schema.Number,
      }),
    ),
    junctions: Schema.Array(
      Schema.Struct({ x: Schema.Number, y: Schema.Number, pins: Schema.Array(Schema.String) }),
    ),
    warnings: Schema.Array(Schema.String),
  }),
})
  .annotate(Tool.Title, "Plan a circuit change")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const CanvasSymbolsTool = Tool.make("canvas_symbols", {
  ...shared,
  description:
    "Search the built-in schematic symbol library before adding parts. Returns symbol names and their pin names. Typical parts are resistors, capacitors, inductors, diodes, LEDs, transistors, op-amps, connectors, grounds and power flags. If nothing matches an IC, use canvas_add with `pins` instead.",
  parameters: Schema.Struct({
    query: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)).annotate({
      description: "Free text such as resistor, capacitor, opamp or ground.",
    }),
    limit: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 40 }))),
  }),
  success: Schema.Struct({
    symbols: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        kind: Schema.String,
        prefix: Schema.String,
        value: Schema.String,
        sizeMm: Schema.Number,
        pins: Schema.Array(Schema.String),
      }),
    ),
  }),
})
  .annotate(Tool.Title, "Search circuit symbols")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const CanvasAddTool = Tool.make("canvas_add", {
  ...shared,
  description: `${SKETCH_ONLY}Add parts to the hand-drawn sketch. Place every part in one call, then connect their pins with canvas_wire. Returns each part's ref and pin names for wiring. ${COORDINATES}`,
  parameters: Schema.Struct({ components: Components }),
  success: Schema.Struct({ parts: Schema.Array(CompactPartSchema) }),
})
  .annotate(Tool.Title, "Add circuit components")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const CanvasWireTool = Tool.make("canvas_wire", {
  ...shared,
  description: `${SKETCH_ONLY}Connect sketch pins with wires. Use REF.PIN names from canvas_add and canvas_read, for example U1.SW to L1.1. Batch all connections in one call; each wire draws in order.`,
  parameters: Schema.Struct({
    connections: Schema.Array(CanvasConnection).check(Schema.isMaxLength(100)),
  }),
  success: Schema.Struct({
    added: Schema.Int,
    wires: Schema.Array(CanvasConnection),
  }),
})
  .annotate(Tool.Title, "Wire circuit pins")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const CanvasUpdateTool = Tool.make("canvas_update", {
  ...shared,
  description: `Edit this thread's Canvas: move, rotate, resize or relabel parts, remove parts, disconnect wires, or re-route a wire through a point. Batch edits in one call. ${COORDINATES}`,
  parameters: Schema.Struct({
    edits: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          ref: Schema.String.check(Schema.isMinLength(1)),
          x: Schema.optionalKey(Schema.Number),
          y: Schema.optionalKey(Schema.Number),
          rotation: Schema.optionalKey(CanvasRotation),
          value: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(80))),
          sizeMm: Schema.optionalKey(Schema.Number),
        }),
      ).check(Schema.isMaxLength(50)),
    ),
    remove: Schema.optionalKey(
      Schema.Array(Schema.String.check(Schema.isMinLength(1))).check(Schema.isMaxLength(50)),
    ),
    disconnect: Schema.optionalKey(Schema.Array(CanvasConnection).check(Schema.isMaxLength(100))),
    bends: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          from: Schema.String.check(Schema.isMinLength(1)),
          to: Schema.String.check(Schema.isMinLength(1)),
          bend: Schema.optionalKey(
            Schema.Struct({
              x: Schema.Number,
              y: Schema.Number,
            }).annotate({
              description:
                "Waypoint in millimetres on the sheet, +Y up, that the wire must pass through.",
            }),
          ),
        }),
      ).check(Schema.isMaxLength(100)),
    ).annotate({
      description:
        "Re-route existing wires through a point. Omit `bend` for a wire to clear its waypoint and let the router choose again.",
    }),
  }),
  success: CompactDesignSchema,
})
  .annotate(Tool.Title, "Edit circuit components")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(Tool.Idempotent, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const CanvasClearTool = Tool.make("canvas_clear", {
  ...shared,
  description: `${SKETCH_ONLY}Clear the hand-drawn sketch, parts and wires.`,
  parameters: Schema.Struct({}),
  success: Schema.Struct({ cleared: Schema.Boolean }),
})
  .annotate(Tool.Title, "Clear the circuit canvas")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, true)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const CanvasRenderTool = Tool.make("canvas_render", {
  description:
    "Render this thread's Canvas as a PNG and inspect your own drawing. Use it after adding parts or wires to check spacing, wires crossing symbols, and overlapping parts, then fix problems with canvas_update. The image uses the same layout and routing as the user's Canvas. `warnings` lists parts off the sheet or overlapping; `buses` lists the rails drawn for ground and supply nets; `crossings` counts wires that cross each other.",
  parameters: Schema.Struct({
    appearance: Schema.optionalKey(
      Schema.Literals(["dark", "light"]).annotate({
        description:
          "Match the user's theme when comparing the image with their Canvas. Default dark.",
      }),
    ),
  }),
  success: Schema.Struct({
    parts: Schema.Int,
    wires: Schema.Int,
    warnings: Schema.Array(Schema.String),
    buses: Schema.Array(
      Schema.Struct({
        kind: Schema.Literals(["power", "ground"]),
        yMm: Schema.Number,
        pins: Schema.Array(Schema.String),
      }),
    ),
    crossings: Schema.Int,
    screenshot: Schema.Struct({
      mimeType: Schema.Literal("image/png"),
      data: Schema.String,
      width: Schema.Int,
      height: Schema.Int,
    }),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    CanvasService.CanvasService,
    HtmlRender.HtmlRender,
  ],
})
  .annotate(Tool.Title, "Render the circuit canvas")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(Tool.Idempotent, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const CanvasToolkit = Toolkit.make(
  CanvasReadTool,
  CanvasPlanTool,
  CanvasSymbolsTool,
  CanvasAddTool,
  CanvasWireTool,
  CanvasUpdateTool,
  CanvasClearTool,
);

export const CanvasRenderToolkit = Toolkit.make(CanvasRenderTool);
