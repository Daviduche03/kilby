// @effect-diagnostics nodeBuiltinImport:off globalTimers:off - the runner is the thread boundary: hashing and the kill timer are plain Node work behind it, and callers reach this through an Effect service.
import * as NodeCrypto from "node:crypto";
import * as NodeWorkerThreads from "node:worker_threads";

import { CadModelError } from "./model.ts";
import { runJob } from "./worker.ts";
import type { CadExportFile, CadModel, CadRunner, CadRunnerOptions } from "./types.ts";
import type { CadJob, CadOutcome } from "./worker.ts";

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_CACHE_BYTES = 96 * 1024 * 1024;

/**
 * The worker imports the package entry instead of receiving a copy of the kernel, so dev, tests and
 * a build all go through one loader path. `eval: true` keeps Node from resolving a worker file of
 * its own, which sidesteps TS-vs-JS entirely; the thread exists so a runaway model can be killed.
 */
const WORKER_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
import(workerData.entry).then((module) => {
  parentPort.on("message", async (job) => {
    try {
      const outcome = await module.runJob(job);
      const buffers =
        outcome.kind === "render" ? [outcome.positions, outcome.indices] : [outcome.bytes];
      parentPort.postMessage({ id: job.id, ok: true, outcome }, buffers);
    } catch (error) {
      parentPort.postMessage({
        id: job.id,
        ok: false,
        phase: typeof error?.phase === "string" ? error.phase : "build",
        message: String(error?.message ?? error),
      });
    }
  });
}).catch((error) => {
  parentPort.postMessage({ ok: false, phase: "load", message: String(error?.message ?? error) });
});
`;

type ReplyPhase = "load" | "params" | "build" | "mesh" | "timeout";

interface Reply {
  readonly id?: number;
  readonly ok?: boolean;
  readonly phase?: string;
  readonly message?: string;
  readonly outcome?: CadOutcome;
}

interface CacheEntry {
  readonly bytes: number;
  readonly value: CadModel | CadExportFile;
}

function phaseOf(value: string | undefined): ReplyPhase {
  return value === "load" || value === "params" || value === "mesh" || value === "timeout"
    ? value
    : "build";
}

function toModel(outcome: CadOutcome): CadModel {
  if (outcome.kind !== "render") throw new Error("Expected a render outcome.");
  return {
    mesh: {
      positions: new Float32Array(outcome.positions),
      indices: new Uint32Array(outcome.indices),
    },
    bounds: outcome.bounds,
    volumeMm3: outcome.volumeMm3,
    triangleCount: outcome.triangleCount,
    diagnostics: outcome.diagnostics,
  };
}

function toFile(outcome: CadOutcome): CadExportFile {
  if (outcome.kind !== "export") throw new Error("Expected an export outcome.");
  return { bytes: new Uint8Array(outcome.bytes), fileName: outcome.fileName };
}

function outcomeBytes(outcome: CadOutcome): number {
  return outcome.kind === "render"
    ? outcome.positions.byteLength + outcome.indices.byteLength
    : outcome.bytes.byteLength;
}

/**
 * One OpenCascade instance per worker costs hundreds of megabytes of wasm heap, so the pool is one
 * thread by design: jobs queue instead of multiplying. Edits are debounced upstream, and identical
 * jobs are answered from cache, so the queue stays short in practice.
 */
export function createCadRunner(options: CadRunnerOptions = {}): CadRunner {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const cacheBudget = options.cacheBytes ?? DEFAULT_CACHE_BYTES;
  const entry = options.workerEntry ?? new URL("./worker.ts", import.meta.url).href;

  const cache = new Map<string, CacheEntry>();
  let cacheBytes = 0;
  let hits = 0;
  let misses = 0;
  let worker: NodeWorkerThreads.Worker | null = null;
  let disposed = false;
  let nextId = 1;
  let queue: Promise<unknown> = Promise.resolve();

  // A worker we ended ourselves must not report its exit as a failed job: the replacement is
  // already serving the next one.
  const terminated = new WeakSet<NodeWorkerThreads.Worker>();
  // Set when the host could not start the thread at all, which is a packaging problem rather than
  // a model problem. The job still runs, on this thread, without a timeout.
  let workerUnavailable = false;

  // A tagged object rather than an Error subclass: Effect's lint forbids extending native errors,
  // and this one never leaves the runner.
  const workerUnavailableError = (cause: unknown) => ({
    _tag: "CadWorkerUnavailable" as const,
    message: cause instanceof Error ? cause.message : String(cause),
  });
  type WorkerUnavailable = ReturnType<typeof workerUnavailableError>;

  const isWorkerUnavailable = (value: unknown): value is WorkerUnavailable =>
    typeof value === "object" &&
    value !== null &&
    "_tag" in value &&
    value._tag === "CadWorkerUnavailable";

  let pending: {
    readonly id: number;
    readonly resolve: (outcome: CadOutcome) => void;
    readonly reject: (error: unknown) => void;
    readonly timer: ReturnType<typeof setTimeout>;
  } | null = null;

  function failPending(error: unknown): void {
    const current = pending;
    if (current === null) return;
    pending = null;
    clearTimeout(current.timer);
    current.reject(error);
  }

  function killWorker(): void {
    const dying = worker;
    worker = null;
    if (dying === null) return;
    terminated.add(dying);
    void dying.terminate();
  }

  function startWorker(): NodeWorkerThreads.Worker {
    const started = new NodeWorkerThreads.Worker(WORKER_SOURCE, {
      eval: true,
      workerData: { entry },
    });
    started.on("message", (reply: Reply) => {
      // A reply without an id never reached a job: the worker failed to import its entry.
      if (reply.id === undefined) {
        workerUnavailable = true;
        failPending(workerUnavailableError(reply.message ?? "The CAD worker could not start."));
        return;
      }
      const current = pending;
      if (current === null) return;
      if (reply.id !== current.id) return;
      pending = null;
      clearTimeout(current.timer);
      if (reply.ok === true && reply.outcome !== undefined) {
        current.resolve(reply.outcome);
        return;
      }
      current.reject(
        new CadModelError({
          phase: phaseOf(reply.phase),
          message: reply.message ?? "The CAD worker failed without a message.",
        }),
      );
    });
    started.on("error", (error) => {
      if (worker === started) worker = null;
      if (terminated.has(started)) return;
      workerUnavailable = true;
      failPending(workerUnavailableError(error));
    });
    started.on("exit", () => {
      if (worker === started) worker = null;
      if (terminated.has(started)) return;
      failPending(workerUnavailableError(new Error("The CAD worker exited before answering.")));
    });
    return started;
  }

  function dispatch(job: CadJob): Promise<CadOutcome> {
    if (workerUnavailable) return runJob(job);
    return dispatchToWorker(job).catch((error: unknown) => {
      if (!isWorkerUnavailable(error)) throw error;
      const dying = worker;
      worker = null;
      if (dying !== null) {
        terminated.add(dying);
        void dying.terminate();
      }
      return runJob(job);
    });
  }

  function dispatchToWorker(job: CadJob): Promise<CadOutcome> {
    worker ??= startWorker();
    const thread = worker;
    const id = nextId;
    nextId += 1;

    return new Promise<CadOutcome>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pending?.id !== id) return;
        pending = null;
        killWorker();
        reject(
          new CadModelError({
            phase: "timeout",
            message: `The model did not finish within ${timeoutMs} ms and was stopped.`,
          }),
        );
      }, timeoutMs);

      const holder = { id, resolve, reject, timer };
      pending = holder;
      try {
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker thread has a port, not a target origin
        thread.postMessage({ ...job, id });
      } catch (error) {
        pending = null;
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  function keyOf(job: CadJob): string {
    const hash = NodeCrypto.createHash("sha256");
    hash.update(job.kind).update("|").update(job.source).update("|");
    hash.update(
      JSON.stringify(
        Object.fromEntries(Object.entries(job.params).sort(([a], [b]) => a.localeCompare(b))),
      ),
    );
    if (job.kind === "export") hash.update(`|${job.format}|${job.name}`);
    return hash.digest("hex");
  }

  function remember(key: string, value: CadModel | CadExportFile, bytes: number): void {
    if (bytes > cacheBudget) return;
    const previous = cache.get(key);
    if (previous !== undefined) {
      cache.delete(key);
      cacheBytes -= previous.bytes;
    }
    cache.set(key, { bytes, value });
    cacheBytes += bytes;
    while (cacheBytes > cacheBudget) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      const dropped = cache.get(oldest);
      cache.delete(oldest);
      cacheBytes -= dropped?.bytes ?? 0;
    }
  }

  function submit<T>(job: CadJob, select: (outcome: CadOutcome) => T): Promise<T> {
    if (disposed) return Promise.reject(new Error("The CAD runner is disposed."));
    const key = keyOf(job);

    const hit = cache.get(key);
    if (hit !== undefined) {
      hits += 1;
      // Re-inserting moves the entry to the end, which is what makes the eviction order an LRU.
      cache.delete(key);
      cache.set(key, hit);
      return Promise.resolve(hit.value as T);
    }

    misses += 1;
    const run = () => dispatch(job);
    const started = queue.then(run, run);
    queue = started.catch(() => undefined);

    return started.then((outcome) => {
      const value = select(outcome);
      remember(key, value as CadModel | CadExportFile, outcomeBytes(outcome));
      return value;
    });
  }

  return {
    render: (source, params = {}) => submit({ kind: "render", source, params }, toModel),
    exportFile: (source, params, format, name = "model") =>
      submit({ kind: "export", source, params, format, name }, toFile),
    stats: {
      get hits() {
        return hits;
      },
      get misses() {
        return misses;
      },
    },
    dispose: () => {
      disposed = true;
      failPending(new Error("The CAD runner was disposed."));
      killWorker();
      return Promise.resolve();
    },
  };
}
