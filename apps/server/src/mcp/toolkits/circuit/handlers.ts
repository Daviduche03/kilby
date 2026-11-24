import { CIRCUIT_GUIDE } from "@kilby/shared/circuitGuide";
import * as Effect from "effect/Effect";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { CircuitToolkit } from "./tools.ts";

export const layer = McpToolAccess.toLayer(CircuitToolkit, {
  circuit_guide: McpToolAccess.reads(() => Effect.succeed({ guide: CIRCUIT_GUIDE })),
});
