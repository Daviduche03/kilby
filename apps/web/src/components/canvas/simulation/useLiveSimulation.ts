import { msg, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import type { DesignPart } from "../sampleCircuit";
import type { OperatingPoint, Transient } from "./engine";
import type { SimWires } from "./simOverlay.logic";
import EngineWorkerUrl from "./engine.worker?worker&url";

export interface LiveSimulation<T> {
  readonly result: T | null;
  readonly running: boolean;
  readonly error: string | null;
}

interface SimulationInput {
  readonly parts: readonly DesignPart[];
  readonly wires: SimWires;
  readonly supplyVoltage: number | null;
}

type SolverMethod = "operatingPoint" | "transient";

interface WorkerReply {
  readonly id: number;
  readonly result?: unknown;
  readonly error?: string;
}

const DEBOUNCE_MS = 150;
/** ngspice can abort a deck without resolving the engine's promise; never spin on it forever. */
const SOLVE_TIMEOUT_MS = 20_000;

async function runSolverDirect(args: {
  id: number;
  input: SimulationInput;
  method: SolverMethod;
  setState: React.Dispatch<React.SetStateAction<LiveSimulation<unknown>>>;
  requestRef: React.MutableRefObject<number>;
  inFlightRef: React.MutableRefObject<(SimulationInput & { readonly id: number }) | null>;
}) {
  const engine = await import("./engine");
  const solve = args.method === "transient" ? engine.runTransient : engine.runOperatingPoint;
  const result = await solve(args.input.parts, args.input.wires, {
    supplyVoltage: args.input.supplyVoltage,
  });
  if (args.id !== args.requestRef.current) return;
  args.inFlightRef.current = null;
  args.setState({ result: result as never, running: false, error: null });
}

async function runSolverDirectSafely(args: {
  id: number;
  input: SimulationInput;
  method: SolverMethod;
  setState: React.Dispatch<React.SetStateAction<LiveSimulation<unknown>>>;
  requestRef: React.MutableRefObject<number>;
  inFlightRef: React.MutableRefObject<(SimulationInput & { readonly id: number }) | null>;
}) {
  try {
    await runSolverDirect(args);
  } catch (error) {
    if (args.id !== args.requestRef.current) return;
    args.inFlightRef.current = null;
    args.setState({ result: null, running: false, error: errorText(error) });
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The engine and its wasm stay off the UI thread; the bundled worker handles both analyses. */
function createSolverWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  try {
    return new Worker(EngineWorkerUrl, { type: "module" });
  } catch {
    return null;
  }
}

function useSolverRun<T>(
  method: SolverMethod,
  parts: readonly DesignPart[],
  wires: SimWires,
  enabled: boolean,
  supplyVoltage: number | null,
): LiveSimulation<T> {
  const m = useMessages();
  const [state, setState] = useState<LiveSimulation<T>>({
    result: null,
    running: false,
    error: null,
  });
  const workerRef = useRef<Worker | null>(null);
  const workerBrokenRef = useRef(false);
  const requestRef = useRef(0);
  const inFlightRef = useRef<(SimulationInput & { readonly id: number }) | null>(null);
  const lastRunRef = useRef<SimulationInput | null>(null);
  const watchdogRef = useRef<number | null>(null);

  const clearWatchdog = useEffectEvent(() => {
    if (watchdogRef.current === null) return;
    window.clearTimeout(watchdogRef.current);
    watchdogRef.current = null;
  });

  function startWatchdog(id: number) {
    clearWatchdog();
    watchdogRef.current = window.setTimeout(() => {
      watchdogRef.current = null;
      if (id !== requestRef.current) return;
      inFlightRef.current = null;
      workerRef.current?.terminate();
      workerRef.current = null;
      setState({
        result: null,
        running: false,
        error: m(
          msg("The solver did not finish within {seconds} s and was stopped.", {
            seconds: String(SOLVE_TIMEOUT_MS / 1000),
          }),
        ),
      });
    }, SOLVE_TIMEOUT_MS);
  }

  function runDirect(id: number, input: SimulationInput) {
    void runSolverDirectSafely({
      id,
      input,
      method,
      setState: setState as React.Dispatch<React.SetStateAction<LiveSimulation<unknown>>>,
      requestRef,
      inFlightRef,
    });
  }

  function ensureWorker(): Worker | null {
    if (workerRef.current !== null) return workerRef.current;
    if (workerBrokenRef.current) return null;
    const worker = createSolverWorker();
    if (worker === null) {
      workerBrokenRef.current = true;
      return null;
    }
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const reply = event.data;
      if (reply.id !== requestRef.current) return;
      clearWatchdog();
      inFlightRef.current = null;
      if (reply.result !== undefined) {
        setState({ result: reply.result as T, running: false, error: null });
        return;
      }
      setState({ result: null, running: false, error: reply.error ?? null });
    };
    worker.onerror = () => {
      clearWatchdog();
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
    inFlightRef.current = {
      id,
      parts: input.parts,
      wires: input.wires,
      supplyVoltage: input.supplyVoltage,
    };
    setState((current) => ({ result: current.result, running: true, error: null }));

    const worker = ensureWorker();
    if (worker === null) {
      runDirect(id, input);
      return;
    }
    try {
      worker.postMessage({
        id,
        method,
        parts: input.parts,
        wires: input.wires,
        supplyVoltage: input.supplyVoltage,
      });
      startWatchdog(id);
    } catch {
      runDirect(id, input);
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- debounces design edits into the solver and stops stale work when disabled
  useEffect(() => {
    if (!enabled) {
      requestRef.current += 1;
      inFlightRef.current = null;
      clearWatchdog();
      return;
    }
    const last = lastRunRef.current;
    if (
      last !== null &&
      last.parts === parts &&
      last.wires === wires &&
      last.supplyVoltage === supplyVoltage
    )
      return;
    const timer = window.setTimeout(() => {
      lastRunRef.current = { parts, wires, supplyVoltage };
      run({ parts, wires, supplyVoltage });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [parts, wires, enabled, supplyVoltage]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the solver worker for the hook's lifetime
  useEffect(() => {
    return () => {
      requestRef.current += 1;
      clearWatchdog();
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  return enabled || !state.running ? state : { ...state, running: false };
}

/**
 * Re-solves the DC operating point after edits settle. The worker is reused across edits and
 * terminated on unmount; any failure becomes `error` instead of throwing.
 */
export function useLiveSimulation(
  parts: readonly DesignPart[],
  wires: SimWires,
  enabled: boolean,
): LiveSimulation<OperatingPoint> {
  return useSolverRun<OperatingPoint>("operatingPoint", parts, wires, enabled, null);
}

/**
 * Re-solves the transient after edits settle. Only mount this while the wave view is visible: each
 * run is a full `.tran` sweep.
 */
export function useTransientSimulation(
  parts: readonly DesignPart[],
  wires: SimWires,
  enabled: boolean,
  supplyVoltage: number | null = null,
): LiveSimulation<Transient> {
  return useSolverRun<Transient>("transient", parts, wires, enabled, supplyVoltage);
}
