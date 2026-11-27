import { CIRCUIT_FOOTPRINT_GRAMMAR, searchCircuitCatalog } from "@kilby/shared/circuitCatalog";
import { circuitGuideSection } from "@kilby/shared/circuitGuide";
import { OrchestratorMcpFailure } from "@kilby/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ProjectService from "../../../project/ProjectService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { inspectCircuit } from "../../../circuit/CircuitChecker.ts";
import { CircuitToolkit } from "./tools.ts";

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

const resolveCircuitPath = Effect.fn("mcp.circuit.resolvePath")(function* (rawPath: string) {
  const path = yield* Path.Path;
  const scope = yield* McpInvocationContext.McpInvocationContext;
  if (scope.thread === undefined) {
    return yield* invalid("Circuit checks need an agent running inside a thread.");
  }
  const threads = yield* ThreadManagementService.ThreadManagementService;
  const caller = yield* threads
    .getThreadShell(scope.thread.threadId)
    .pipe(Effect.orElseSucceed(() => null));
  const projects = yield* ProjectService.ProjectService;
  const project =
    caller === null
      ? Option.none()
      : yield* projects.getById(caller.projectId).pipe(Effect.orElseSucceed(() => Option.none()));
  const workspaceRoot =
    caller?.worktreePath ?? Option.getOrUndefined(project)?.workspaceRoot ?? process.cwd();
  const resolved = path.isAbsolute(rawPath)
    ? path.normalize(rawPath)
    : path.resolve(workspaceRoot, rawPath);
  if (!resolved.endsWith(".kilby") && !resolved.endsWith(".tsx")) {
    return yield* invalid("Pass a `.kilby` file (or a legacy `.tsx` circuit).");
  }
  return resolved;
});

export const layer = McpToolAccess.toLayer(CircuitToolkit, {
  circuit_guide: McpToolAccess.reads(({ section }) =>
    Effect.succeed({ guide: circuitGuideSection(section) }),
  ),
  footprint_search: McpToolAccess.reads(({ query, limit }) =>
    Effect.tryPromise({
      try: async () => {
        const { searchFootprints } = await import("@kilby/circuit-eval");
        return {
          grammar: CIRCUIT_FOOTPRINT_GRAMMAR,
          footprints: [...(await searchFootprints(query ?? "", limit ?? 40))],
        };
      },
      catch: (cause) =>
        new OrchestratorMcpFailure({
          code: "orchestration_error",
          message: cause instanceof Error ? cause.message : String(cause),
        }),
    }),
  ),
  component_catalog: McpToolAccess.reads(({ query }) =>
    Effect.succeed({ elements: searchCircuitCatalog(query ?? "") }),
  ),
  circuit_check: McpToolAccess.reads(({ path: rawPath, includeBom, includePlacement }) =>
    Effect.gen(function* () {
      const path = yield* resolveCircuitPath(rawPath);
      const fileSystem = yield* FileSystem.FileSystem;
      const source = yield* fileSystem
        .readFileString(path)
        .pipe(
          Effect.mapError(() =>
            invalid(
              `Could not read ${path}. Create the .kilby file first, or pass its absolute path.`,
            ),
          ),
        );
      const evaluation = yield* Effect.tryPromise({
        try: async () => {
          const { evaluateCircuitSource } = await import("@kilby/circuit-eval");
          return evaluateCircuitSource(source, "circuit.tsx", path);
        },
        catch: (cause) =>
          new OrchestratorMcpFailure({
            code: "orchestration_error",
            message: cause instanceof Error ? cause.message : String(cause),
          }),
      });
      const result = inspectCircuit(evaluation.circuitJson);
      return {
        path,
        ok: result.ok,
        checks: [...result.checks],
        errors: [...result.errors],
        warnings: [...result.warnings],
        bom: includeBom === false ? [] : [...result.bom],
        placement:
          includePlacement === false
            ? { board: null, components: [], overlaps: [] }
            : {
                board: result.placement.board,
                components: [...result.placement.components],
                overlaps: [...result.placement.overlaps],
              },
      };
    }),
  ),
});
