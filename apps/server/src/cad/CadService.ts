import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { createCadRunner, type CadExportFile, type CadModel, type CadParams } from "@kilby/cad";

/**
 * The kernel runs on one worker per server, because each OpenCascade instance costs hundreds of
 * megabytes. The service owns that worker's lifetime and nothing else: the model contract, the
 * cache and the timeout all live in `@kilby/cad`.
 */
export class CadRenderError extends Schema.TaggedError<
  CadRenderError,
  { readonly brand: unique symbol }
>()("CadRenderError", {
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
>()("kilby/cad/CadService/Cad") {}

const PHASES = ["load", "params", "build", "mesh", "timeout"] as const;

/** The runner reports failures as `<phase>: message`; anything else is a build failure. */
const toRenderError = (cause: unknown) => {
  const phase =
    typeof cause === "object" && cause !== null && "phase" in cause ? String(cause.phase) : "";
  return new CadRenderError({
    phase: (PHASES as readonly string[]).includes(phase)
      ? (phase as (typeof PHASES)[number])
      : "build",
    message: cause instanceof Error ? cause.message : String(cause),
  });
};

/**
 * The worker entry is a sibling of whichever module this code ends up in: source points at the TS
 * file, a bundle at the emitted chunk. Getting it wrong is survivable because the runner falls back
 * to solving on this thread, but it costs the timeout, so the path has to be right for a release.
 */
const workerEntry = (() => {
  const fromSource = import.meta.url.endsWith(".ts");
  return new URL(fromSource ? "../cad-worker.ts" : "./cad-worker.mjs", import.meta.url).href;
})();

const make = Effect.gen(function* () {
  const runner = yield* Effect.acquireRelease(
    Effect.sync(() => createCadRunner({ workerEntry })),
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
