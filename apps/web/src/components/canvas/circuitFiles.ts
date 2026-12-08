import { runAtomCommand } from "@kilby/client-runtime/state/runtime";
import type { EnvironmentId, ProjectEntry } from "@kilby/contracts";

import { useDirectoryEntries } from "~/components/files/useDirectoryEntries";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";

const KILBY_FILE_EXTENSION = ".kilby";
const SELECTED_SHEET_STORAGE_PREFIX = "kilby.circuit-sheet";
const LEGACY_CIRCUIT_FILE_PATH = "index.circuit.tsx";
const NEW_CIRCUIT_FILE_NAME = "untitled.kilby";
const NEW_CIRCUIT_FILE_CONTENTS =
  'export default () => (\n  <board width="40mm" height="30mm" />\n);\n';

/** One sheet on disk: a root-level circuit file the canvas can evaluate. */
export interface CircuitFile {
  readonly path: string;
  readonly name: string;
  readonly legacy: boolean;
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

function circuitSheetStorageKey(environmentId: EnvironmentId, workspaceRoot: string): string {
  return `${SELECTED_SHEET_STORAGE_PREFIX}:${environmentId}:${workspaceRoot}`;
}

export function readStoredCircuitSheet(
  environmentId: EnvironmentId,
  workspaceRoot: string,
): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(circuitSheetStorageKey(environmentId, workspaceRoot));
  } catch {
    return null;
  }
}

export function writeStoredCircuitSheet(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  path: string,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(circuitSheetStorageKey(environmentId, workspaceRoot), path);
  } catch {
    // A blocked storage write must not break sheet switching.
  }
}

function circuitFileName(path: string): string {
  if (path === LEGACY_CIRCUIT_FILE_PATH) return "index";
  const file = fileName(path);
  if (file.endsWith(KILBY_FILE_EXTENSION)) return file.slice(0, -KILBY_FILE_EXTENSION.length);
  const dot = file.lastIndexOf(".");
  return dot <= 0 ? file : file.slice(0, dot);
}

export function toEvaluationEntrypoint(path: string): string {
  return path.endsWith(KILBY_FILE_EXTENSION)
    ? `${path.slice(0, -KILBY_FILE_EXTENSION.length)}.tsx`
    : path;
}

function listCircuitFiles(entries: readonly ProjectEntry[]): readonly CircuitFile[] {
  const files: CircuitFile[] = entries
    .filter(
      (entry) =>
        entry.kind === "file" &&
        !entry.path.includes("/") &&
        entry.path.endsWith(KILBY_FILE_EXTENSION),
    )
    .map((entry) => ({ path: entry.path, name: circuitFileName(entry.path), legacy: false }))
    .sort((left, right) => left.name.localeCompare(right.name));
  if (files.length > 0) return files;
  const legacy = entries.find(
    (entry) => entry.kind === "file" && entry.path === LEGACY_CIRCUIT_FILE_PATH,
  );
  return legacy === undefined
    ? []
    : [{ path: legacy.path, name: circuitFileName(legacy.path), legacy: true }];
}

export function useCircuitFiles(environmentId: EnvironmentId, workspaceRoot: string) {
  const { entries, refresh, ready, error } = useDirectoryEntries(environmentId, workspaceRoot);
  const files = listCircuitFiles(entries);

  const createFile = async (): Promise<CircuitFile> => {
    const used = new Set(entries.map((entry) => entry.path));
    const stem = NEW_CIRCUIT_FILE_NAME.slice(0, -KILBY_FILE_EXTENSION.length);
    let path = NEW_CIRCUIT_FILE_NAME;
    let number = 1;
    while (used.has(path)) {
      number += 1;
      path = `${stem}-${number}${KILBY_FILE_EXTENSION}`;
    }

    const result = await runAtomCommand(appAtomRegistry, projectEnvironment.writeFile, {
      environmentId,
      input: { cwd: workspaceRoot, relativePath: path, contents: NEW_CIRCUIT_FILE_CONTENTS },
    });
    if (result._tag === "Failure") throw new Error("Could not create a sheet.");

    refresh();
    return { path, name: circuitFileName(path), legacy: false };
  };

  return { files, ready, error, refresh, createFile };
}
