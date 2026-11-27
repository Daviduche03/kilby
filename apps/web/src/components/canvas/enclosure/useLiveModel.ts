import type { CadModel, CadParams, CadRuntime } from "@kilby/cad/browser";
import { useEffect, useEffectEvent, useRef, useState } from "react";

export interface LiveModel {
  readonly model: CadModel | null;
  readonly running: boolean;
  readonly error: string | null;
  /** False until the kernel has booted, which is what makes the first render slow. */
  readonly ready: boolean;
  readonly exportFile: (format: "stl" | "step") => Promise<Uint8Array | null>;
}

interface CadBundle {
  readonly cad: CadRuntime;
  readonly model: Parameters<CadRuntime["render"]>[0];
  readonly encodeStl: (mesh: CadModel["mesh"], name?: string) => ArrayBuffer;
}

const DEBOUNCE_MS = 250;

/**
 * One kernel per tab: the 23 MB wasm and the OpenCascade boot are paid once, when the model view is
 * first opened, and every render after that reuses the same instance.
 */
let bundlePromise: Promise<CadBundle> | null = null;

function loadBundle(): Promise<CadBundle> {
  bundlePromise ??= (async () => {
    const [cadModule, wasm] = await Promise.all([
      import("@kilby/cad/browser"),
      import("replicad-opencascadejs/wasm?url"),
    ]);
    return {
      cad: cadModule.createBrowserCad(wasm.default),
      model: cadModule.enclosureModel,
      encodeStl: cadModule.encodeStl,
    };
  })().catch((error: unknown) => {
    bundlePromise = null;
    throw error;
  });
  return bundlePromise;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Re-renders the model after edits settle. A build is synchronous inside the kernel, so this is
 * debounced rather than run per keystroke, and a failed build keeps the last good model so the
 * parameters that broke it stay visible.
 */
export function useLiveModel(params: CadParams, enabled: boolean): LiveModel {
  const [state, setState] = useState<{
    model: CadModel | null;
    running: boolean;
    error: string | null;
  }>({ model: null, running: false, error: null });
  const [ready, setReady] = useState(false);
  const bundleRef = useRef<CadBundle | null>(null);
  const requestRef = useRef(0);

  const run = useEffectEvent(async (next: CadParams) => {
    const id = requestRef.current + 1;
    requestRef.current = id;
    setState((current) => ({ ...current, running: true, error: null }));
    try {
      const bundle = bundleRef.current ?? (await loadBundle());
      bundleRef.current = bundle;
      setReady(true);
      const model = await bundle.cad.render(bundle.model, next);
      if (id !== requestRef.current) return;
      setState({ model, running: false, error: null });
    } catch (error) {
      if (id !== requestRef.current) return;
      setState((current) => ({ model: current.model, running: false, error: errorText(error) }));
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- debounces parameter edits into the kernel and drops stale work when the view closes
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => void run(params), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [params, enabled]);

  return {
    model: state.model,
    running: state.running,
    error: state.error,
    ready,
    exportFile: async (format) => {
      const bundle = bundleRef.current ?? (await loadBundle());
      bundleRef.current = bundle;
      try {
        if (format === "stl") {
          const model = state.model ?? (await bundle.cad.render(bundle.model, params));
          return new Uint8Array(bundle.encodeStl(model.mesh, "kilby-case"));
        }
        return new Uint8Array(await bundle.cad.exportStep(bundle.model, params));
      } catch (error) {
        setState((current) => ({ ...current, error: errorText(error) }));
        return null;
      }
    },
  };
}
