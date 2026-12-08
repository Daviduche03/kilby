import type { AnyCircuitElement } from "circuit-json";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import {
  circuitEvaluationKey,
  readCircuitEvaluation,
  writeCircuitEvaluation,
} from "./circuitEvaluationCache";
import WorkerUrl from "./circuitWorker?worker&url";

export interface CircuitEvaluation {
  readonly status: "idle" | "running" | "ready" | "error";
  readonly circuitJson: readonly AnyCircuitElement[] | null;
  readonly error: string | null;
}

interface WorkerResponse {
  readonly id: number;
  readonly circuitJson?: AnyCircuitElement[];
  readonly error?: string;
}

let worker: Worker | null = null;
let nextRequest = 0;
const pending = new Map<
  number,
  {
    readonly resolve: (circuitJson: AnyCircuitElement[]) => void;
    readonly reject: (error: Error) => void;
  }
>();

const failPending = (error: Error) => {
  for (const request of pending.values()) request.reject(error);
  pending.clear();
  worker?.terminate();
  worker = null;
};

const circuitWorker = (): Worker => {
  if (worker !== null) return worker;
  const created = new Worker(WorkerUrl, { type: "module" });
  created.onmessage = (event: MessageEvent<WorkerResponse>) => {
    const response = event.data;
    const request = pending.get(response.id);
    if (request === undefined) return;
    pending.delete(response.id);
    if (response.error !== undefined) request.reject(new Error(response.error));
    else request.resolve(response.circuitJson ?? []);
  };
  created.onerror = (event) => {
    failPending(new Error(event.message || "The circuit worker failed."));
  };
  worker = created;
  return created;
};

const evaluate = (source: string, entrypoint: string) =>
  new Promise<AnyCircuitElement[]>((resolve, reject) => {
    const created = circuitWorker();
    const id = ++nextRequest;
    pending.set(id, { resolve, reject });
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Worker.postMessage has no targetOrigin
    created.postMessage({ id, files: { [entrypoint]: source }, entrypoint });
  });

/** One evaluation at a time; a new source waits for the previous run to settle. */
let queue: Promise<unknown> = Promise.resolve();
const evaluateQueued = (source: string, entrypoint: string) => {
  const result = queue.then(() => evaluate(source, entrypoint));
  queue = result.catch(() => undefined);
  return result;
};

// Reopening the Canvas should not pay the evaluator's cold start again for unchanged source.
const CACHE_LIMIT = 8;
const cache = new Map<string, readonly AnyCircuitElement[]>();
const inFlight = new Map<string, Promise<readonly AnyCircuitElement[]>>();
const cacheKey = (entrypoint: string, source: string) => circuitEvaluationKey(entrypoint, source);

const remember = (key: string, circuitJson: readonly AnyCircuitElement[]) => {
  if (cache.size >= CACHE_LIMIT && !cache.has(key)) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  cache.set(key, circuitJson);
};

const evaluateCached = (source: string, entrypoint: string) => {
  const key = cacheKey(entrypoint, source);
  const hit = cache.get(key);
  if (hit !== undefined) return Promise.resolve(hit);
  const running = inFlight.get(key);
  if (running !== undefined) return running;
  const pending = (async () => {
    // A relaunch should paint the last sheet immediately instead of re-running the evaluator.
    const stored = await readCircuitEvaluation(key);
    if (stored !== null) {
      remember(key, stored);
      return stored;
    }
    const circuitJson = await evaluateQueued(source, entrypoint);
    remember(key, circuitJson);
    void writeCircuitEvaluation(key, circuitJson);
    return circuitJson;
  })().finally(() => inFlight.delete(key));
  inFlight.set(key, pending);
  return pending;
};

/** Starts the evaluator and fills the cache without React state, so the Canvas can open warm. */
export function prewarmCircuitEvaluation(source: string, entrypoint: string): void {
  if (source.trim() === "") return;
  void evaluateCached(source, entrypoint).catch(() => undefined);
}

export function useCircuitEvaluation(input: {
  readonly source: string | null;
  readonly entrypoint: string;
  /** The saved sheet path, so evaluator errors name the .kilby file rather than its TSX entrypoint. */
  readonly displayEntrypoint?: string | null;
  readonly enabled: boolean;
}): CircuitEvaluation {
  const [state, setState] = useState<CircuitEvaluation & { readonly source: string | null }>({
    status: "idle",
    circuitJson: null,
    error: null,
    source: null,
  });
  const request = useRef(0);

  const run = useEffectEvent(async () => {
    if (!input.enabled || input.source === null) return;
    const id = ++request.current;
    // Keep the last drawing on screen while the next sheet evaluates.
    setState((current) => ({
      status: "running",
      circuitJson: current.circuitJson,
      error: null,
      source: input.source,
    }));
    try {
      const circuitJson = await evaluateCached(input.source, input.entrypoint);
      if (id !== request.current) return;
      setState({ status: "ready", circuitJson, error: null, source: input.source });
    } catch (error) {
      if (id !== request.current) return;
      const message = error instanceof Error ? error.message : String(error);
      setState((current) => ({
        status: "error",
        circuitJson: current.circuitJson,
        error: input.displayEntrypoint
          ? message.split(input.entrypoint).join(input.displayEntrypoint)
          : message,
        source: input.source,
      }));
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- paints the saved evaluation from IndexedDB before the worker starts
  useEffect(() => {
    if (!input.enabled || input.source === null) return;
    const key = cacheKey(input.entrypoint, input.source);
    if (cache.has(key)) return;
    let cancelled = false;
    void readCircuitEvaluation(key).then((circuitJson) => {
      if (cancelled || circuitJson === null || cache.has(key)) return;
      remember(key, circuitJson);
      setState((current) =>
        current.source === input.source && current.status === "ready"
          ? current
          : { status: "ready", circuitJson, error: null, source: input.source },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [input.enabled, input.source, input.entrypoint]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- evaluates saved project source in a worker and mirrors its result
  useEffect(() => {
    if (!input.enabled || input.source === null) {
      request.current += 1;
      return;
    }
    if (cache.has(cacheKey(input.entrypoint, input.source))) return;
    const timer = window.setTimeout(() => void run(), 350);
    return () => window.clearTimeout(timer);
  }, [input.enabled, input.source, input.entrypoint]);

  if (!input.enabled || input.source === null) {
    return { status: "idle", circuitJson: null, error: null };
  }
  const cachedCircuitJson = cache.get(cacheKey(input.entrypoint, input.source));
  if (cachedCircuitJson !== undefined) {
    return { status: "ready", circuitJson: cachedCircuitJson, error: null };
  }
  if (state.source === input.source) return state;
  // Keep the previous drawing on screen while the new source evaluates; a stale error would mislead.
  return { status: "running", circuitJson: state.circuitJson, error: null };
}
