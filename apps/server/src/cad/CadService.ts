import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { createCadRunner, type CadExportFile, type CadModel, type CadParams } from "@kilby/cad";
import { CadModelError } from "@kilby/cad";

/**
 * The kernel runs on one worker per server, because each OpenCascade instance costs hundreds of
 * megabytes. The service owns that worker's lifetime and nothing else: the model contract, the
 * cache and the timeout all live in `@kilby/cad`.
 */
export class CadRenderError extends Schema.TaggedError<CadRenderError>()("CadRenderError", {
  phase: Schema.Literals(["load", "params", "build", "mesh", "timeout"]),
  message: Schema.String,
}) {}

export class Cad extends Context.Service<
  Cad,
  {
    readonly render: (source: string, params: CadParams) => Effect.Effect<CadModel, CadRenderError>;
    readonly exportFile: (
      source: string,
      params: CadParams,
      format: "stl" | "step",
      name: string,
    ) => Effect.Effect<CadExportFile, CadRenderError>;
  }
>()("t3/cad/Cad") {}

const toRenderError = (cause: unknown) =>
  new CadRenderError({
    phase: cause instanceof CadModelError ? cause.phase : "build",
    message: cause instanceof Error ? cause.message : String(cause),
  });

const make = Effect.gen(function* () {
  const runner = yield* Effect.acquireRelease(
    Effect.sync(() => createCadRunner()),
    (instance) => Effect.promise(() => instance.dispose()),
  );

  const render = Effect.fn("Cad.render")(function* (source: string, params: CadParams) {
    return yield* Effect.tryPromise({
      try: () => runner.render(source, params),
      catch: toRenderError,
    });
  });

  const exportFile = Effect.fn("Cad.exportFile")(function* (
    source: string,
    params: CadParams,
    format: "stl" | "step",
    name: string,
  ) {
    return yield* Effect.tryPromise({
      try: () => runner.exportFile(source, params, format, name),
      catch: toRenderError,
    });
  });

  return Cad.of({ render, exportFile });
});

// `Layer.effect` runs the acquisition inside the layer's scope, so the worker dies with the layer.
export const layer = Layer.effect(Cad, make);
