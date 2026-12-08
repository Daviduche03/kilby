import { OrchestratorMcpFailure } from "@kilby/contracts";
import * as Schema from "effect/Schema";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import * as Cad from "../../../cad/CadService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";

const CadDiagnosticSchema = Schema.Struct({
  severity: Schema.Literals(["warning", "error"]),
  message: Schema.String,
});

const CadBoundsSchema = Schema.Struct({
  min: Schema.Struct({ x: Schema.Number, y: Schema.Number, z: Schema.Number }),
  max: Schema.Struct({ x: Schema.Number, y: Schema.Number, z: Schema.Number }),
});

const CadParamsSchema = Schema.Record(
  Schema.String,
  Schema.Union([Schema.Number, Schema.Boolean, Schema.String]),
);

const cadReadDependencies = [
  Cad.Cad,
  McpInvocationContext.McpInvocationContext,
  ThreadManagementService.ThreadManagementService,
  ProjectService.ProjectService,
  FileSystem.FileSystem,
  Path.Path,
];

const CadGuideTool = Tool.make("cad_guide", {
  description:
    "Return the Kilby CAD guide, or one section by title/slug (the-contract, where-models-live, units-and-orientation, the-case-model-complete, design-rules, workflow, what-the-failures-mean, do-not-guess-physical-facts). Call before writing or changing a mechanical model.",
  parameters: Schema.Struct({
    section: Schema.optional(Schema.String).annotate({
      description: "Section title or slug. Omit for the full guide.",
    }),
  }),
  success: Schema.Struct({ guide: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
})
  .annotate(Tool.Title, "Read the CAD authoring guide")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

const CadCheckTool = Tool.make("cad_check", {
  description:
    "Build a `.kilby/cad` model headlessly and return its dimensions, volume, triangle count and diagnostics. Relative paths resolve from this thread's workspace. Run after every mechanical edit. The numbers are the check: a bounding box larger than the board means a wrong parameter, and a volume near the bounding box means a solid block.",
  parameters: Schema.Struct({
    path: Schema.String.annotate({
      description: "Workspace-relative or absolute path to a `.ts` model file.",
    }),
    params: Schema.optional(CadParamsSchema).annotate({
      description: "Parameter overrides to check without editing the file.",
    }),
  }),
  success: Schema.Struct({
    path: Schema.String,
    ok: Schema.Boolean,
    bounds: CadBoundsSchema,
    sizeMm: Schema.Struct({ x: Schema.Number, y: Schema.Number, z: Schema.Number }),
    volumeCm3: Schema.Number,
    fillRatio: Schema.Number,
    triangleCount: Schema.Number,
    diagnostics: Schema.Array(CadDiagnosticSchema),
    notes: Schema.Array(Schema.String),
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: cadReadDependencies,
})
  .annotate(Tool.Title, "Check a CAD model")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const CadExportTool = Tool.make("cad_export", {
  description:
    "Build a `.kilby/cad` model and write it to disk: `stl` for printing, `step` for a fabricator or another CAD tool. Returns the path and the file size. Defaults to `<model>.stl` or `.step` next to the model.",
  parameters: Schema.Struct({
    path: Schema.String.annotate({
      description: "Workspace-relative or absolute path to a `.ts` model file.",
    }),
    format: Schema.Literals(["stl", "step"]).annotate({
      description: "`stl` is the print mesh; `step` keeps exact surfaces and units.",
    }),
    out: Schema.optional(Schema.String).annotate({
      description: "Destination file path. Defaults to the model path with the format's extension.",
    }),
    params: Schema.optional(CadParamsSchema).annotate({
      description: "Parameter overrides to export without editing the file.",
    }),
  }),
  success: Schema.Struct({
    path: Schema.String,
    format: Schema.Literals(["stl", "step"]),
    bytes: Schema.Number,
  }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: cadReadDependencies,
})
  .annotate(Tool.Title, "Export a CAD model")
  .annotate(Tool.Readonly, false)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const CadToolkit = Toolkit.make(CadGuideTool, CadCheckTool, CadExportTool);
