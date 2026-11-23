import { useEffect, useEffectEvent, useRef, useState } from "react";

import type { DesignPart } from "../sampleCircuit";
import { runOperatingPoint, type OperatingPoint } from "./engine";
import type { SimWires } from "./simOverlay.logic";

export interface LiveSimulation {
  readonly result: OperatingPoint | null;
  readonly running: boolean;
  readonly error: string | null;
}

interface SimulationInput {
  readonly parts: readonly DesignPart[];
  readonly wires: SimWires;
}

interface WorkerReply {
  readonly id: number;
  readonly result?: OperatingPoint;
  readonly error?: string;
}

const DEBOUNCE_MS = 150;
const INITIAL: LiveSimulation = { result: null, running: false, error: null };

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * A module worker built from a blob that imports the engine by URL, so the wasm warm-up and the
 * solve stay off the UI thread. Returns null when workers or blob URLs are unavailable.
 */
function createSimulationWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  try {
    const engineUrl = new URL("./engine.ts", import.meta.url).href;
    const source = `
      let engine = null;
      self.onmessage = async (event) => {
        const { id, parts, wires } = event.data;
        try {
          engine ??= import(${JSON.stringify(engineUrl)});
          const { runOperatingPoint } = await engine;
          const result = await runOperatingPoint(parts, wires);
          self.postMessage({ id, result });
        } catch (error) {
          self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
        }
      };
    `;
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    try {
      return new Worker(url, { type: "module" });
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

/**
 * Re-solves the operating point after edits settle. The worker is reused across edits and
 * terminated on unmount; any failure becomes `error` instead of throwing.
 */
export function useLiveSimulation(
  parts: readonly DesignPart[],
  wires: SimWires,
  enabled: boolean,
): LiveSimulation {
  const [state, setState] = useState<LiveSimulation>(INITIAL);
  const workerRef = useRef<Worker | null>(null);
  const workerBrokenRef = useRef(false);
  const requestRef = useRef(0);
  const inFlightRef = useRef<(SimulationInput & { readonly id: number }) | null>(null);
  const lastRunRef = useRef<SimulationInput | null>(null);

  function runDirect(id: number, input: SimulationInput) {
    void runOperatingPoint(input.parts, input.wires)
      .then((result) => {
        if (id !== requestRef.current) return;
        inFlightRef.current = null;
        setState({ result, running: false, error: null });
      })
      .catch((error: unknown) => {
        if (id !== requestRef.current) return;
        inFlightRef.current = null;
        setState({ result: null, running: false, error: errorText(error) });
      });
  }

  function ensureWorker(): Worker | null {
    if (workerRef.current !== null) return workerRef.current;
    if (workerBrokenRef.current) return null;
    const worker = createSimulationWorker();
    if (worker === null) {
      workerBrokenRef.current = true;
      return null;
    }
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const reply = event.data;
      if (reply.id !== requestRef.current) return;
      inFlightRef.current = null;
      if (reply.result !== undefined) {
        setState({ result: reply.result, running: false, error: null });
        return;
      }
      setState({ result: null, running: false, error: reply.error ?? null });
    };
    worker.onerror = () => {
      const pending = inFlightRef.current;
      workerBrokenRef.current = true;
      worker.terminate();
      workerRef.current = null;
      if (pending !== null && pending.id === requestRef.current) runDirect(pending.id, pending);
    };
    workerRef.current = worker;
    return worker;
  }

  const run = useEffectEvent((input: SimulationInput) => {
    const id = requestRef.current + 1;
    requestRef.current = id;
    inFlightRef.current = { id, parts: input.parts, wires: input.wires };
    setState((current) => ({ result: current.result, running: true, error: null }));

    const worker = ensureWorker();
    if (worker === null) {
      runDirect(id, input);
      return;
    }
    try {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a dedicated worker has a port, not a target origin
      worker.postMessage({ id, parts: input.parts, wires: input.wires });
    } catch {
      runDirect(id, input);
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- debounces design edits into the solver and stops stale work when disabled
  useEffect(() => {
    if (!enabled) {
      requestRef.current += 1;
      inFlightRef.current = null;
      return;
    }
    const last = lastRunRef.current;
    if (last !== null && last.parts === parts && last.wires === wires) return;
    const timer = window.setTimeout(() => {
      lastRunRef.current = { parts, wires };
      run({ parts, wires });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [parts, wires, enabled]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the solver worker for the hook's lifetime
  useEffect(() => {
    return () => {
      requestRef.current += 1;
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  return enabled || !state.running ? state : { ...state, running: false };
}
