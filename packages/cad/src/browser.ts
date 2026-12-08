import { setOC } from "replicad";
import opencascade from "replicad-opencascadejs";

import { createCad, type CadRuntime } from "./runtime.ts";

export type { CadRuntime };

export { CadModelError, loadModel, resolveParams } from "./runtime.ts";
export type { CadModelContext, CadModelModule, CadModelPhase } from "./runtime.ts";
export { encodeStl } from "./stl.ts";
export { enclosureDefaults, enclosureModel } from "./models/enclosure.ts";
export type * from "./types.ts";

/**
 * The browser boot: the wasm arrives as a URL the bundler serves, so a tab that opens the model
 * view pays for the kernel and a tab that never does pays nothing.
 */
export function createBrowserCad(wasmUrl: string): CadRuntime {
  let ready: Promise<void> | null = null;
  const prepare = () => {
    ready ??= (async () => {
      const OC = await opencascade({ locateFile: () => wasmUrl });
      setOC(OC);
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    });
    return ready;
  };
  return createCad(prepare);
}
