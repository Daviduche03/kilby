import * as NodeModule from "node:module";

import { setOC } from "replicad";

/**
 * OpenCascade is a 23 MB wasm module that costs ~0.6 s to boot, so one instance per process is
 * booted lazily and shared. Loaded via createRequire: the single-executable CLI build rejects
 * static imports of file-backed packages like this one.
 */
const nodeRequire = NodeModule.createRequire(import.meta.url);
const opencascade = nodeRequire(
  "replicad-opencascadejs",
) as typeof import("replicad-opencascadejs").default;
const wasmPath = nodeRequire.resolve("replicad-opencascadejs/wasm");

let ready: Promise<void> | null = null;

export function prepareCad(): Promise<void> {
  ready ??= (async () => {
    // OpenCascade narrates every STEP write on stdout; the build itself reports through return
    // values, so the kernel's chatter is noise here. Real failures still arrive on stderr.
    const OC = await opencascade({ locateFile: () => wasmPath, print: () => undefined });
    setOC(OC);
  })().catch((error: unknown) => {
    ready = null;
    throw error;
  });
  return ready;
}
