import type { EnvironmentId, ScopedThreadRef } from "@kilby/contracts";

import { useEffect, useEffectEvent, useMemo, useState } from "react";

import { warmCircuitViewers } from "~/circuit/preloadCircuitViewers";
import { useCircuitEvaluation } from "~/circuit/useCircuitEvaluation";
import { circuitChecks } from "./circuitChecks";
import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";
import { CanvasPanel } from "./CanvasPanel";
import {
  type CircuitFile,
  readStoredCircuitSheet,
  toEvaluationEntrypoint,
  useCircuitFiles,
  writeStoredCircuitSheet,
} from "./circuitFiles";

interface CanvasSurfaceProps {
  environmentId: EnvironmentId;
  workspaceRoot: string | undefined;
  visible: boolean;
  threadRef: ScopedThreadRef;
  workspaceMutationId: string | null;
}

export function CanvasSurface(props: CanvasSurfaceProps) {
  if (props.workspaceRoot === undefined) {
    return (
      <CanvasPanel
        key={`${props.threadRef.environmentId}:${props.threadRef.threadId}`}
        visible={props.visible}
        threadRef={props.threadRef}
        workspaceRoot=""
        codeSource={null}
        circuitFiles={[]}
        activeCircuitPath={null}
      />
    );
  }
  return <CanvasSurfaceWithRoot {...props} workspaceRoot={props.workspaceRoot} />;
}

function CanvasSurfaceWithRoot(props: CanvasSurfaceProps & { workspaceRoot: string }) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- schedules an idle renderer preload
  useEffect(() => {
    if (!props.visible) return;
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(warmCircuitViewers, { timeout: 4_000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(warmCircuitViewers, 1_000);
    return () => window.clearTimeout(id);
  }, [props.visible]);

  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const {
    files,
    createFile,
    refresh: refreshFiles,
  } = useCircuitFiles(props.environmentId, props.workspaceRoot);
  // Remember the sheet across launches: files sort by name, so the default is often the oldest one.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores the last sheet once the listing arrives
  useEffect(() => {
    if (selectedPath !== null) return;
    const stored = readStoredCircuitSheet(props.environmentId, props.workspaceRoot);
    if (stored !== null && files.some((entry) => entry.path === stored)) setSelectedPath(stored);
  }, [files, props.environmentId, props.workspaceRoot, selectedPath]);
  const selectCircuitFile = (path: string) => {
    setSelectedPath(path);
    writeStoredCircuitSheet(props.environmentId, props.workspaceRoot, path);
  };
  const active: CircuitFile | null =
    (selectedPath === null ? null : files.find((file) => file.path === selectedPath)) ??
    files[0] ??
    null;
  const file = useProjectFileQuery(
    props.environmentId,
    props.workspaceRoot,
    active?.path ?? null,
    active !== null,
  );
  const refreshFile = file.refresh;
  const refresh = useEffectEvent(() => {
    refreshFiles();
    refreshFile();
  });
  // oxlint-disable-next-line react/exhaustive-effect-dependencies, t3code/no-unreasoned-state-sync -- rereads the agent-written circuit files after a workspace mutation
  useEffect(() => refresh(), [props.workspaceMutationId]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the rendered circuit in step with an agent editing the files outside this panel
  useEffect(() => {
    if (!props.visible) return;
    const timer = window.setInterval(() => refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [props.visible]);
  const source = file.data?.contents ?? null;
  const evaluation = useCircuitEvaluation({
    source,
    entrypoint: active ? toEvaluationEntrypoint(active.path) : "circuit.tsx",
    displayEntrypoint: active ? active.path : null,
    enabled: source !== null,
  });
  const circuitJson = evaluation.circuitJson;
  const checks = useMemo(() => circuitChecks(circuitJson ?? []), [circuitJson]);
  return (
    <CanvasPanel
      key={`${props.threadRef.environmentId}:${props.threadRef.threadId}`}
      visible={props.visible}
      threadRef={props.threadRef}
      workspaceRoot={props.workspaceRoot}
      codeSource={active !== null && source !== null ? { path: active.path, source } : null}
      circuitJson={evaluation.circuitJson}
      circuitError={evaluation.error}
      circuitChecks={checks}
      evaluating={evaluation.status === "running"}
      circuitFiles={files}
      activeCircuitPath={active?.path ?? null}
      onSelectCircuitFile={selectCircuitFile}
      onCreateCircuitFile={() => {
        void createFile()
          .then((created) => selectCircuitFile(created.path))
          .catch((error) => console.error("Could not create a sheet.", error));
      }}
    />
  );
}
