import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  ProviderInstanceId,
  ThreadId,
  type Project,
} from "@kilby/contracts";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";

import * as Cad from "../../../cad/CadService.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as CadHandlers from "./handlers.ts";
import { CadToolkit } from "./tools.ts";

const environmentId = EnvironmentId.make("environment:cad");
const threadId = ThreadId.make("thread:cad");

const MODEL = `
export const defaults = { size: 20 };
export const main = ({ replicad, params }) =>
  replicad.makeBaseBox(params.size, params.size, params.size);
`;

it.effect("checks a model file and rejects a path outside the convention", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fileSystem.makeTempDirectoryScoped({ prefix: "kilby-cad-" });
    const modelPath = path.join(root, "cube.ts");
    yield* fileSystem.writeFileString(modelPath, MODEL);

    const dependencies = Layer.mergeAll(
      Cad.layer,
      Layer.succeed(McpInvocationContext.McpInvocationContext, {
        environmentId,
        requestNamespace: "provider:cad",
        thread: {
          threadId,
          providerSessionId: "provider:cad",
          providerInstanceId: ProviderInstanceId.make("codex"),
        },
        client: undefined,
        capabilities: new Set(["orchestration" as const]),
        issuedAt: 0,
      }),
      Layer.mock(ThreadManagement.ThreadManagementService)({
        getThreadShell: () =>
          Effect.succeed({ ...liveThreadShell(threadId), worktreePath: root } as never),
      }),
      Layer.mock(ProjectService.ProjectService)({
        getById: () => Effect.succeed(Option.none<Project>()),
      }),
    );

    yield* Effect.gen(function* () {
      const toolkit = yield* CadToolkit;
      const call = (name: "cad_check" | "cad_export" | "cad_guide", params: object) =>
        toolkit.handle(name as never, params as never).pipe(
          Stream.unwrap,
          Stream.runCollect,
          Effect.map((parts) => parts.at(-1)?.result as Record<string, unknown> | undefined),
        );

      const guide = yield* call("cad_guide", { section: "workflow" });
      expect(String(guide?.guide)).toContain("cad_check");

      const checked = yield* call("cad_check", { path: "cube.ts" });
      expect(checked).toMatchObject({ ok: true, triangleCount: 12 });
      const size = checked?.["sizeMm"] as { x: number } | undefined;
      expect(size?.x).toBeCloseTo(20, 4);

      const exported = yield* call("cad_export", { path: "cube.ts", format: "stl" });
      expect(exported?.format).toBe("stl");
      expect(Number(exported?.bytes)).toBeGreaterThan(84);
      expect(yield* fileSystem.exists(path.join(root, "cube.stl"))).toBe(true);

      expect(yield* call("cad_check", { path: "notes.txt" })).toMatchObject({
        code: "invalid_request",
      });
      expect(yield* call("cad_check", { path: "missing.ts" })).toMatchObject({
        code: "invalid_request",
      });
    }).pipe(
      Effect.provide(
        McpToolAccess.HandlersLayer.layer(CadHandlers.layer).pipe(Layer.provideMerge(dependencies)),
      ),
    );
  }).pipe(Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))),
);
