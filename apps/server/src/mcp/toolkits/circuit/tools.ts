import { OrchestratorMcpFailure } from "@kilby/contracts";
import * as Schema from "effect/Schema";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as ProjectService from "../../../project/ProjectService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const CircuitCheckSchema = Schema.Struct({
  id: Schema.String,
  type: Schema.String,
  severity: Schema.Literals(["error", "warning"]),
  title: Schema.String,
  message: Schema.String,
  ref: Schema.NullOr(Schema.String),
  fix: Schema.NullOr(Schema.String),
});

const CircuitBomRowSchema = Schema.Struct({
  refs: Schema.Array(Schema.String),
  quantity: Schema.Number,
  value: Schema.NullOr(Schema.String),
  footprint: Schema.NullOr(Schema.String),
  mpn: Schema.NullOr(Schema.String),
  doNotPlace: Schema.Boolean,
});

const CircuitPlacementSchema = Schema.Struct({
  board: Schema.NullOr(Schema.Struct({ width: Schema.Number, height: Schema.Number })),
  components: Schema.Array(
    Schema.Struct({
      ref: Schema.String,
      footprint: Schema.NullOr(Schema.String),
      x: Schema.Number,
      y: Schema.Number,
      width: Schema.Number,
      height: Schema.Number,
      layer: Schema.NullOr(Schema.String),
      outsideBoard: Schema.Boolean,
    }),
  ),
  overlaps: Schema.Array(Schema.Tuple([Schema.String, Schema.String])),
});

const CircuitCheckResultSchema = Schema.Struct({
  path: Schema.String,
  ok: Schema.Boolean,
  checks: Schema.Array(CircuitCheckSchema),
  errors: Schema.Array(CircuitCheckSchema),
  warnings: Schema.Array(CircuitCheckSchema),
  bom: Schema.Array(CircuitBomRowSchema),
  placement: CircuitPlacementSchema,
});

const circuitReadDependencies = [
  McpInvocationContext.McpInvocationContext,
  ThreadManagementService.ThreadManagementService,
  ProjectService.ProjectService,
  FileSystem.FileSystem,
  Path.Path,
];

const CircuitGuideTool = Tool.make("circuit_guide", {
  description:
    "Return the Kilby circuit authoring guide, or one section by title/slug (minimal-file, rules, before-writing, footprints, javascript, nets, pin-order-and-polarity, check-and-iterate, pcb-placement, schematic-layout, element-catalog, common-mistakes). Call before writing or changing a circuit file.",
  parameters: Schema.Struct({
    section: Schema.optional(Schema.String).annotate({
      description: "Section title or slug. Omit for the full guide.",
    }),
  }),
  success: Schema.Struct({ guide: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
})
  .annotate(Tool.Title, "Read the circuit authoring guide")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const FootprintSearchTool = Tool.make("footprint_search", {
  description:
    "Search real tscircuit footprint strings. Returns the exact name, pin count, and PCB courtyard size, plus the footprint grammar. Call before guessing `footprint`. Empty query lists common footprints.",
  parameters: Schema.Struct({
    query: Schema.optional(Schema.String).annotate({
      description: "Substring match, such as `dip`, `0805`, `pinrow`, `sod123`, or `qfn`.",
    }),
    limit: Schema.optional(
      Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 })),
    ).annotate({ description: "Maximum results. Defaults to 40." }),
  }),
  success: Schema.Struct({
    grammar: Schema.String,
    footprints: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        kind: Schema.Literals(["sized", "package", "connector", "fixed"]),
        pinCount: Schema.NullOr(Schema.Number),
        widthMm: Schema.NullOr(Schema.Number),
        heightMm: Schema.NullOr(Schema.Number),
        valid: Schema.Boolean,
        error: Schema.optional(Schema.String),
      }),
    ),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
})
  .annotate(Tool.Title, "Search circuit footprints")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const ComponentCatalogTool = Tool.make("component_catalog", {
  description:
    "Look up circuit elements, their required and common props, pin numbers/names and polarity, accepted footprints, and an example. Call before using an element or prop you have not verified. Empty query returns every element.",
  parameters: Schema.Struct({
    query: Schema.optional(Schema.String).annotate({
      description: "Element name or text, such as `led`, `chip`, `polarity`, or `header`.",
    }),
  }),
  success: Schema.Struct({
    elements: Schema.Array(
      Schema.Struct({
        element: Schema.String,
        summary: Schema.String,
        requiredProps: Schema.Array(Schema.String),
        commonProps: Schema.Array(Schema.String),
        pins: Schema.Array(
          Schema.Struct({
            number: Schema.Number,
            names: Schema.Array(Schema.String),
            polarity: Schema.optional(
              Schema.Literals(["positive", "negative", "wiper", "interchangeable"]),
            ),
          }),
        ),
        footprints: Schema.String,
        example: Schema.String,
      }),
    ),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
})
  .annotate(Tool.Title, "Look up circuit elements")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const CircuitCheckTool = Tool.make("circuit_check", {
  description:
    "Evaluate a `.kilby` file headlessly and return the Canvas errors, warnings with fix hints, grouped BOM, and PCB placement. Relative paths resolve from this thread's workspace. Run after every circuit edit.",
  parameters: Schema.Struct({
    path: Schema.String.annotate({
      description: "Workspace-relative or absolute path to a `.kilby` file.",
    }),
    includeBom: Schema.optional(Schema.Boolean).annotate({
      description: "Include grouped BOM rows. Defaults to true.",
    }),
    includePlacement: Schema.optional(Schema.Boolean).annotate({
      description: "Include board and component placement. Defaults to true.",
    }),
  }),
  success: CircuitCheckResultSchema,
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: circuitReadDependencies,
})
  .annotate(Tool.Title, "Check a circuit file")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const CircuitToolkit = Toolkit.make(
  CircuitGuideTool,
  FootprintSearchTool,
  ComponentCatalogTool,
  CircuitCheckTool,
);
