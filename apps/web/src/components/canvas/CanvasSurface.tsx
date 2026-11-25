import type { EnvironmentId, ScopedThreadRef } from "@kilby/contracts";

import { useEffect, useEffectEvent, useState } from "react";

import { warmCircuitViewers } from "~/circuit/preloadCircuitViewers";
import { useCircuitEvaluation } from "~/circuit/useCircuitEvaluation";
import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";
import { CanvasPanel } from "./CanvasPanel";
import {
  type CircuitFile,
  circuitFileName,
  toEvaluationEntrypoint,
  useCircuitFiles,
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
  const active: CircuitFile | null =
    selectedPath === null
      ? (files[0] ?? null)
      : (files.find((file) => file.path === selectedPath) ?? {
          path: selectedPath,
          name: circuitFileName(selectedPath),
          legacy: false,
        });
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
    enabled: source !== null,
  });
  const circuitWarnings =
    evaluation.circuitJson?.filter(
      (element) =>
        typeof element === "object" &&
        element !== null &&
        "type" in element &&
        typeof element.type === "string" &&
        element.type.endsWith("_warning"),
    ).length ?? 0;
  return (
    <CanvasPanel
      key={`${props.threadRef.environmentId}:${props.threadRef.threadId}`}
      visible={props.visible}
      threadRef={props.threadRef}
      codeSource={active !== null && source !== null ? { path: active.path, source } : null}
      circuitJson={evaluation.circuitJson}
      circuitError={evaluation.error}
      circuitWarnings={circuitWarnings}
      evaluating={evaluation.status === "running"}
      circuitFiles={files}
      activeCircuitPath={active?.path ?? null}
      onSelectCircuitFile={(path) => setSelectedPath(path)}
      onCreateCircuitFile={() => {
        void createFile()
          .then((created) => setSelectedPath(created.path))
          .catch((error) => console.error("Could not create a sheet.", error));
      }}
    />
  );
}
