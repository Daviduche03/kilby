import { OrchestratorMcpFailure } from "@kilby/contracts";
import * as Schema from "effect/Schema";
import { Tool, Toolkit } from "effect/ai";

const CircuitGuideTool = Tool.make("circuit_guide", {
  description:
    "Return the Kilby circuit authoring guide: .kilby file shape, tscircuit TSX elements, footprints, traces, schematic placement, and common mistakes. Call before writing or changing a circuit file.",
  parameters: Schema.Struct({}),
  success: Schema.Struct({ guide: Schema.String }),
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false);

export const CircuitToolkit = Toolkit.make(CircuitGuideTool);
