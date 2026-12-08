import * as NodeModule from "node:module";

import { setOC } from "replicad";
import opencascade from "replicad-opencascadejs";

/**
 * OpenCascade is a 23 MB wasm module that costs ~0.6 s to boot, so one instance per process is
 * booted lazily and shared. It is not thread safe: every solve must stay on one worker. The wasm
 * next to the package has to be resolved explicitly under Node, where `import.meta.url` fetch
 * tricks do not apply.
 */
const wasmPath = NodeModule.createRequire(import.meta.url).resolve("replicad-opencascadejs/wasm");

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
