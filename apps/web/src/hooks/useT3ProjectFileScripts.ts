import {
  PROJECT_FILE_NAMES,
  type EnvironmentId,
  type T3ProjectFile,
  type T3ProjectFileScript,
} from "@kilby/contracts";
import { parseT3ProjectFile } from "@kilby/shared/t3ProjectFile";

import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";

const NO_SCRIPTS: ReadonlyArray<T3ProjectFileScript> = [];
const [PREFERRED_PROJECT_FILE, LEGACY_PROJECT_FILE] = PROJECT_FILE_NAMES;

export interface T3ProjectFileState {
  status: "loading" | "missing" | "invalid" | "valid";
  file: T3ProjectFile | null;
  scripts: ReadonlyArray<T3ProjectFileScript>;
}

export function useT3ProjectFileState(
  environmentId: EnvironmentId,
  cwd: string | null,
): T3ProjectFileState {
  const enabled = cwd !== null;
  const preferred = useProjectFileQuery(environmentId, cwd ?? "", PREFERRED_PROJECT_FILE, enabled);
  const legacy = useProjectFileQuery(environmentId, cwd ?? "", LEGACY_PROJECT_FILE, enabled);
  const query = preferred.data !== null || preferred.isPending ? preferred : legacy;
  const contents = query.data && !query.data.truncated ? query.data.contents : null;
  const isPending =
    preferred.data === null && (preferred.isPending || (query === legacy && legacy.isPending));
  if (contents === null) {
    return {
      status: isPending ? "loading" : "missing",
      file: null,
      scripts: NO_SCRIPTS,
    } as const;
  }
  const file = parseT3ProjectFile(contents);
  if (file === null) {
    return { status: "invalid", file: null, scripts: NO_SCRIPTS } as const;
  }
  return { status: "valid", file, scripts: file.scripts ?? NO_SCRIPTS } as const;
}

export function useT3ProjectFileScripts(
  environmentId: EnvironmentId,
  cwd: string | null,
): ReadonlyArray<T3ProjectFileScript> {
  return useT3ProjectFileState(environmentId, cwd).scripts;
}
