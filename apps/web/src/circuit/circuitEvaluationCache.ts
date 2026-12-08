import type { AnyCircuitElement } from "circuit-json";

const DATABASE_NAME = "kilby-circuit-evaluations";
const DATABASE_VERSION = 1;
const STORE_NAME = "evaluations";
/** Bump when the circuit evaluator changes enough that old JSON would render differently. */
const CACHE_VERSION = 1;
const MAX_ENTRIES = 6;

interface EvaluationRecord {
  readonly key: string;
  readonly circuitJson: readonly AnyCircuitElement[];
  readonly savedAt: number;
}

let databasePromise: Promise<IDBDatabase | null> | null = null;

const requestResult = <T>(request: IDBRequest<T>): Promise<T | null> =>
  new Promise((resolve) => {
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => resolve(null));
  });

const openDatabase = (): Promise<IDBDatabase | null> => {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  databasePromise ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
      request.addEventListener("upgradeneeded", () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      });
      request.addEventListener("success", () => resolve(request.result));
      request.addEventListener("error", () => resolve(null));
      request.addEventListener("blocked", () => resolve(null));
    } catch {
      resolve(null);
    }
  });
  return databasePromise;
};

/** Stable, bounded key: entrypoint plus a hash and length of the sheet source. */
export function circuitEvaluationKey(entrypoint: string, source: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${CACHE_VERSION}:${entrypoint}:${(hash >>> 0).toString(36)}:${source.length}`;
}

export async function readCircuitEvaluation(
  key: string,
): Promise<readonly AnyCircuitElement[] | null> {
  const database = await openDatabase();
  if (database === null) return null;
  try {
    const store = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME);
    const record = await requestResult(store.get(key) as IDBRequest<EvaluationRecord | undefined>);
    return record?.circuitJson ?? null;
  } catch {
    return null;
  }
}

const pruneEvaluations = async (database: IDBDatabase): Promise<void> => {
  const store = database.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME);
  const records = await requestResult(store.getAll() as IDBRequest<EvaluationRecord[]>);
  if (records === null || records.length <= MAX_ENTRIES) return;
  const stale = [...records]
    .sort((left, right) => left.savedAt - right.savedAt)
    .slice(0, records.length - MAX_ENTRIES);
  const write = database.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME);
  for (const record of stale) write.delete(record.key);
};

export async function writeCircuitEvaluation(
  key: string,
  circuitJson: readonly AnyCircuitElement[],
): Promise<void> {
  const database = await openDatabase();
  if (database === null) return;
  try {
    const store = database.transaction(STORE_NAME, "readwrite").objectStore(STORE_NAME);
    store.put({ key, circuitJson, savedAt: Date.now() } satisfies EvaluationRecord);
    await pruneEvaluations(database);
  } catch {
    // A full or unavailable cache must never block the canvas.
  }
}
