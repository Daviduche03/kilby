import * as CliError from "effect/cli/CliError";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { Argument, Command } from "effect/cli";

import { inspectCircuit } from "../circuit/CircuitChecker.ts";

const prettyJson = (value: unknown) => JSON.stringify(value, null, 2);

/** Evaluate a circuit with the same headless path the MCP check uses. */
export const checkCommand = Command.make("check", {
  file: Argument.String("file").pipe(
    Argument.withDescription("A .kilby circuit file to evaluate."),
  ),
}).pipe(
  Command.withDescription(
    "Evaluate a .kilby circuit and print its errors, warnings, BOM, and PCB placement.",
  ),
  Command.withHandler(
    Effect.fn("cli.check")(function* ({ file }) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const resolved = path.resolve(file);
      if (!(yield* fs.exists(resolved).pipe(Effect.orDie))) {
        return yield* new CliError.UserError({
          cause: resolved,
          userMessage: `No circuit file at ${resolved}.`,
        });
      }
      const source = yield* fs.readFileString(resolved).pipe(Effect.orDie);
      const { evaluateCircuitSource } = yield* Effect.tryPromise({
        try: () => import("@kilby/circuit-eval"),
        catch: (cause) =>
          new CliError.UserError({
            cause,
            userMessage: "Could not load the circuit evaluator.",
          }),
      });
      const evaluation = yield* Effect.tryPromise({
        try: () => evaluateCircuitSource(source, "circuit.tsx", resolved),
        catch: (cause) =>
          new CliError.UserError({
            cause,
            userMessage: cause instanceof Error ? cause.message : String(cause),
          }),
      });
      const result = inspectCircuit(evaluation.circuitJson);
      yield* Console.log(
        prettyJson({
          path: resolved,
          ok: result.ok,
          errors: result.errors,
          warnings: result.warnings,
          checks: result.checks,
          bom: result.bom,
          placement: result.placement,
        }),
      );
      if (!result.ok) process.exitCode = 1;
    }),
  ),
);
