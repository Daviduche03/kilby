import {
  PROJECT_FILE_NAMES,
  type EnvironmentId,
  type ProjectFileName,
  type T3ProjectFile,
} from "@kilby/contracts";
import { parseT3ProjectFile } from "@kilby/shared/t3ProjectFile";
import { executeAtomQuery } from "@kilby/client-runtime/state/runtime";

import {
  getProjectFileQueryAtom,
  resolveProjectFileQueryData,
} from "~/components/files/projectFilesQueryState";
import { appAtomRegistry } from "~/rpc/atomRegistry";

async function readProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
  fileName: ProjectFileName,
): Promise<T3ProjectFile | null | undefined> {
  const result = await executeAtomQuery(
    appAtomRegistry,
    getProjectFileQueryAtom(environmentId, workspaceRoot, fileName),
    { reportDefect: false, reportFailure: false },
  );
  const data = resolveProjectFileQueryData(
    environmentId,
    workspaceRoot,
    fileName,
    result._tag === "Success" ? result.value : null,
  );
  if (data === null || data.exists === false) return undefined;
  return data.truncated ? null : parseT3ProjectFile(data.contents);
}

export async function readT3ProjectFile(
  environmentId: EnvironmentId,
  workspaceRoot: string,
): Promise<T3ProjectFile | null> {
  for (const fileName of PROJECT_FILE_NAMES) {
    const file = await readProjectFile(environmentId, workspaceRoot, fileName);
    if (file !== undefined) return file;
  }
  return null;
}
