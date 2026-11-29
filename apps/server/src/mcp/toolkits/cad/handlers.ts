import { cadGuideSection } from "@kilby/shared/cadGuide";
import { OrchestratorMcpFailure } from "@kilby/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import type { CadParams } from "@kilby/cad";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import * as Cad from "../../../cad/CadService.ts";
import { CadToolkit } from "./tools.ts";

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

const resolveModelPath = Effect.fn("mcp.cad.resolvePath")(function* (rawPath: string) {
  const path = yield* Path.Path;
  const scope = yield* McpInvocationContext.McpInvocationContext;
  if (scope.thread === undefined) {
    return yield* invalid("CAD checks need an agent running inside a thread.");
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
  if (!resolved.endsWith(".ts") && !resolved.endsWith(".tsx")) {
    return yield* invalid("Pass a TypeScript model file, e.g. `.kilby/cad/board-case.ts`.");
  }
  return resolved;
});

const readModel = Effect.fn("mcp.cad.readModel")(function* (rawPath: string) {
  const path = yield* resolveModelPath(rawPath);
  const fileSystem = yield* FileSystem.FileSystem;
  const source = yield* fileSystem
    .readFileString(path)
    .pipe(
      Effect.mapError(() =>
        invalid(`Could not read ${path}. Create the model file first, or pass its absolute path.`),
      ),
    );
  return { path, source };
});

const failure = (cause: { readonly phase: string; readonly message: string }) =>
  new OrchestratorMcpFailure({
    code: "orchestration_error",
    message: `CAD ${cause.phase} error: ${cause.message}`,
  });

/** The numbers an agent can actually reason about, so the check is pass/fail on facts, not vibes. */
function notesFor(input: {
  size: { x: number; y: number; z: number };
  volumeMm3: number;
  fillRatio: number;
  triangleCount: number;
}): string[] {
  const notes: string[] = [];
  if (input.triangleCount === 0) notes.push("No triangles: the model produced no geometry.");
  if (input.fillRatio > 0.9) {
    notes.push(
      `Filled in: ${Math.round(input.fillRatio * 100)}% of the bounding box is material. A hollow case is usually 15-40%.`,
    );
  }
  if (input.size.z > 400)
    notes.push("Taller than 400 mm; split the part or expect a print failure.");
  if (input.size.x < 5 || input.size.y < 5)
    notes.push("Smaller than 5 mm on a side; check the units are millimetres.");
  return notes;
}

export const layer = McpToolAccess.toLayer(CadToolkit, {
  cad_guide: McpToolAccess.reads(({ section }) =>
    Effect.succeed({ guide: cadGuideSection(section) }),
  ),
  cad_check: McpToolAccess.reads(({ path: rawPath, params }) =>
    Effect.gen(function* () {
      const { path, source } = yield* readModel(rawPath);
      const cad = yield* Cad.Cad;
      const model = yield* cad
        .render(source, (params ?? {}) as CadParams)
        .pipe(Effect.mapError(failure));
      const size = {
        x: model.bounds.max.x - model.bounds.min.x,
        y: model.bounds.max.y - model.bounds.min.y,
        z: model.bounds.max.z - model.bounds.min.z,
      };
      const boxVolume = size.x * size.y * size.z;
      const fillRatio = boxVolume > 0 ? model.volumeMm3 / boxVolume : 0;
      const diagnostics = [...model.diagnostics];

      return {
        path,
        ok: diagnostics.every((entry) => entry.severity !== "error"),
        bounds: {
          min: { ...model.bounds.min },
          max: { ...model.bounds.max },
        },
        sizeMm: { x: round(size.x), y: round(size.y), z: round(size.z) },
        volumeCm3: round(model.volumeMm3 / 1000),
        fillRatio: round(fillRatio),
        triangleCount: model.triangleCount,
        diagnostics,
        notes: notesFor({
          size,
          volumeMm3: model.volumeMm3,
          fillRatio,
          triangleCount: model.triangleCount,
        }),
      };
    }),
  ),
  cad_export: McpToolAccess.reads(({ path: rawPath, format, out, params }) =>
    Effect.gen(function* () {
      const { path, source } = yield* readModel(rawPath);
      const cad = yield* Cad.Cad;
      const modelPath = yield* Path.Path;
      const name = modelPath.basename(path, modelPath.extname(path));
      const exported = yield* cad
        .exportFile(source, (params ?? {}) as CadParams, format, name)
        .pipe(Effect.mapError(failure));
      const destination =
        out === undefined
          ? `${path.slice(0, path.length - modelPath.extname(path).length)}.${format}`
          : out;
      const target = modelPath.isAbsolute(destination)
        ? destination
        : modelPath.resolve(modelPath.dirname(path), destination);
      const fileSystem = yield* FileSystem.FileSystem;
      yield* fileSystem
        .writeFile(target, exported.bytes)
        .pipe(
          Effect.mapError(() =>
            invalid(`Could not write ${target}. Check the folder exists and is writable.`),
          ),
        );
      return { path: target, format, bytes: exported.bytes.byteLength };
    }),
  ),
});

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
