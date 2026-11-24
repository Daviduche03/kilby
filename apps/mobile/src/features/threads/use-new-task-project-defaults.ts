import { resolveFilesystemReadAccess } from "@kilby/client-runtime/state/filesystem";
import { isScratchProject } from "@kilby/client-runtime/state/projects";
import type { EnvironmentProject } from "@kilby/client-runtime/state/shell";
import type { ProjectReadFileResult } from "@kilby/contracts";
import { DEFAULT_SERVER_SETTINGS, PROJECT_FILE_NAMES } from "@kilby/contracts";
import { resolveNewThreadEnvMode, resolveProjectSettings } from "@kilby/shared/projectSettings";
import { parseT3ProjectFile } from "@kilby/shared/t3ProjectFile";

import { m } from "../../i18n/messages";
import { useEnvironmentServerConfig } from "../../state/entities";
import { useEnvironmentPresentation } from "../../state/presentation";
import { useProjectHasThreads } from "../../state/project-has-threads";
import { projectEnvironment } from "../../state/projects";
import { useEnvironmentQuery } from "../../state/query";
import { environmentSession } from "../../state/session";

/**
 * A project's new-task defaults: server settings merged with its kilby.json. The
 * new-task flow and the home pending-drafts list both read the default
 * workspace mode here, so a draft that never picked one shows what it sends.
 * Every read is a shared per-environment or per-project atom.
 */
export function useNewTaskProjectDefaults(project: EnvironmentProject | null) {
  const serverConfig = useEnvironmentServerConfig(project?.environmentId ?? null);
  const isScratch =
    project !== null && isScratchProject(project, serverConfig?.scratchWorkspaceRoot);
  const hasWorkspace = project !== null && project.workspaceRoot !== "";
  const fileAccessSession = useEnvironmentQuery(
    hasWorkspace ? environmentSession.sessionStateAtom(project.environmentId) : null,
  );
  const fileEnvironment = useEnvironmentPresentation(project?.environmentId ?? null);
  const fileAccess = resolveFilesystemReadAccess(
    {
      isCatalogReady: fileEnvironment.isReady,
      connection: fileEnvironment.presentation?.connection ?? null,
      session: fileAccessSession.data,
      sessionError: fileAccessSession.error,
    },
    m,
  );
  const fileAccessPending = hasWorkspace && fileAccess.isPending;
  const [preferredProjectFileName, legacyProjectFileName] = PROJECT_FILE_NAMES;
  const preferredProjectFileQuery = useEnvironmentQuery(
    fileAccess.canReadFiles && hasWorkspace
      ? projectEnvironment.readFile({
          environmentId: project.environmentId,
          input: {
            cwd: project.workspaceRoot,
            relativePath: preferredProjectFileName,
            allowMissing: true,
          },
        })
      : null,
  );
  const legacyProjectFileQuery = useEnvironmentQuery(
    fileAccess.canReadFiles && hasWorkspace
      ? projectEnvironment.readFile({
          environmentId: project.environmentId,
          input: {
            cwd: project.workspaceRoot,
            relativePath: legacyProjectFileName,
            allowMissing: true,
          },
        })
      : null,
  );
  const preferredProjectFileData = preferredProjectFileQuery.data as ProjectReadFileResult | null;
  const legacyProjectFileData = legacyProjectFileQuery.data as ProjectReadFileResult | null;
  const t3ProjectFileData =
    preferredProjectFileData !== null && preferredProjectFileData.exists !== false
      ? preferredProjectFileData
      : preferredProjectFileQuery.isPending
        ? null
        : legacyProjectFileData;
  const t3ProjectFile =
    t3ProjectFileData === null || t3ProjectFileData.exists === false || t3ProjectFileData.truncated
      ? null
      : parseT3ProjectFile(t3ProjectFileData.contents);
  const projectSettings = resolveProjectSettings(
    serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS,
    project?.id ?? null,
    project,
    t3ProjectFile,
  );
  const projectHasThreads = useProjectHasThreads(project);
  const defaultWorkspaceMode = isScratch
    ? "local"
    : resolveNewThreadEnvMode({
        projectSettings,
        workspaceRoot: project?.workspaceRoot ?? null,
        newProjectsRoot: serverConfig?.newProjectsRoot,
        projectHasThreads,
      });
  // While the project file loads, the environment default is provisional; it may replace it.
  const defaultWorkspaceModeSettled =
    projectSettings.sources.defaultThreadEnvMode !== "environment" ||
    (!preferredProjectFileQuery.isPending &&
      !legacyProjectFileQuery.isPending &&
      !fileAccessPending);
  return {
    serverConfig,
    isScratch,
    projectSettings,
    defaultWorkspaceMode,
    defaultWorkspaceModeSettled,
  };
}
