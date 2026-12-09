// @effect-diagnostics nodeBuiltinImport:off globalConsole:off instanceOfSchema:off - One-shot CLI over the CAD kernel; synchronous Node APIs only.
/**
 * Renders an agent-authored CAD model to STL and, on request, STEP.
 *
 *   node scripts/cad.ts packages/cad/src/models/enclosure.ts --param wall=3 --stl case.stl
 *
 * The model is a TS module exporting `defaults` and `main`. Anything the kernel cannot build is
 * reported with the phase it failed in, so a caller can tell a bad parameter from bad geometry.
 */
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import {
  CadModelError,
  encodeStl,
  exportStep,
  runModel,
  type CadModelModule,
  type CadParams,
} from "@kilby/cad";

interface Args {
  readonly modelPath: string;
  readonly params: CadParams;
  readonly stlPath: string | null;
  readonly stepPath: string | null;
}

function parseArgs(argv: readonly string[]): Args {
  const positional: string[] = [];
  const params: Record<string, number | boolean | string> = {};
  let stlPath: string | null = null;
  let stepPath: string | null = null;

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] ?? "";
    if (argument === "--stl") {
      stlPath = argv[++index] ?? "model.stl";
      continue;
    }
    if (argument === "--step") {
      stepPath = argv[++index] ?? "model.step";
      continue;
    }
    if (argument === "--param") {
      const pair = argv[++index] ?? "";
      const [key, raw] = pair.split("=");
      if (key === undefined || raw === undefined) {
        throw new Error(`--param expects key=value, received "${pair}"`);
      }
      params[key] = raw === "true" ? true : raw === "false" ? false : Number(raw);
      if (typeof params[key] === "number" && !Number.isFinite(params[key] as number)) {
        params[key] = raw;
      }
      continue;
    }
    positional.push(argument);
  }

  const modelPath = positional[0];
  if (modelPath === undefined) {
    throw new Error(
      "Usage: node scripts/cad.ts <model.ts> [--param key=value]… [--stl out.stl] [--step out.step]",
    );
  }
  return { modelPath, params, stlPath, stepPath };
}

function millimetres(value: number): string {
  return `${value.toFixed(1)} mm`;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const modelUrl = NodeURL.pathToFileURL(NodePath.resolve(args.modelPath)).href;
  const module = (await import(modelUrl)) as CadModelModule;

  const started = performance.now();
  const model = await runModel(module, args.params);
  const buildMs = Math.round(performance.now() - started);

  const width = model.bounds.max.x - model.bounds.min.x;
  const height = model.bounds.max.y - model.bounds.min.y;
  const depth = model.bounds.max.z - model.bounds.min.z;

  console.log(
    [
      `bounds   ${millimetres(width)} × ${millimetres(height)} × ${millimetres(depth)}`,
      `volume   ${(model.volumeMm3 / 1000).toFixed(2)} cm³`,
      `mesh     ${model.triangleCount.toLocaleString()} triangles`,
      `build    ${buildMs} ms`,
    ].join("\n"),
  );

  for (const diagnostic of model.diagnostics) {
    console.log(`${diagnostic.severity}: ${diagnostic.message}`);
  }

  if (args.stlPath !== null) {
    const stl = encodeStl(model.mesh, args.modelPath);
    await NodeFSP.writeFile(args.stlPath, new Uint8Array(stl));
    console.log(`wrote    ${args.stlPath} (${Math.round(stl.byteLength / 1024)} KB)`);
  }

  if (args.stepPath !== null) {
    const step = await exportStep(module, args.params);
    await NodeFSP.writeFile(args.stepPath, new Uint8Array(step));
    console.log(`wrote    ${args.stepPath} (${Math.round(step.byteLength / 1024)} KB)`);
  }
}

main().catch((error: unknown) => {
  if (error instanceof CadModelError) {
    console.error(`cad ${error.phase} error: ${error.message}`);
  } else {
    console.error(error instanceof Error ? error.message : String(error));
  }
  process.exitCode = 1;
});
