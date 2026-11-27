// oxlint-disable unicorn/require-post-message-target-origin -- Worker.postMessage has no targetOrigin
import type { AnyCircuitElement } from "circuit-json";

interface Request {
  readonly id: number;
  readonly files: Record<string, string>;
  readonly entrypoint: string;
}

type Response =
  | { readonly id: number; readonly circuitJson: AnyCircuitElement[] }
  | { readonly id: number; readonly error: string };

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage: (message: Response) => void;
};

/**
 * Supplier lookups and CAD metadata fetch over the network, and a sheet with dozens of parts
 * stalls behind their timeouts. The preview only needs the netlist, footprints, and schematic.
 */
const buildPlatform = async () => {
  const { getPlatformConfig } = await import("@tscircuit/eval");
  return { ...getPlatformConfig(), partsEngine: undefined, partsEngineDisabled: true };
};

let platformPromise: Promise<Record<string, unknown>> | null = null;

const loadPlatform = () => {
  platformPromise ??= buildPlatform().catch((error: unknown) => {
    platformPromise = null;
    throw error;
  });
  return platformPromise;
};

const runTscircuit = async (files: Record<string, string>, entrypoint: string) => {
  const { CircuitRunner } = await import("@tscircuit/eval");
  const platform = await loadPlatform();
  const runner = new CircuitRunner({ platform });
  await runner.executeWithFsMap({ fsMap: files, mainComponentPath: entrypoint });
  await runner.renderUntilSettled();
  return runner.getCircuitJson();
};

scope.onmessage = (event) => {
  const { id, files, entrypoint } = event.data;
  void (async () => {
    try {
      const circuitJson = await runTscircuit(files, entrypoint);
      scope.postMessage({ id, circuitJson });
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  })();
};

export type CircuitWorkerRequest = Request;
