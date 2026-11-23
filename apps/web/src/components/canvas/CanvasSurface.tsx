import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";

import { useEffect, useEffectEvent } from "react";

import { useCircuitEvaluation } from "~/circuit/useCircuitEvaluation";
import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";
import { CanvasPanel } from "./CanvasPanel";

/** The tscircuit entry file the agent edits. The Canvas panel renders it when present. */
export const CIRCUIT_FILE_PATH = "index.circuit.tsx";

export function CanvasSurface(props: {
  environmentId: EnvironmentId;
  workspaceRoot: string | undefined;
  visible: boolean;
  threadRef: ScopedThreadRef;
  workspaceMutationId: string | null;
}) {
  const file = useProjectFileQuery(
    props.environmentId,
    props.workspaceRoot ?? "",
    CIRCUIT_FILE_PATH,
    props.workspaceRoot !== undefined,
  );
  const refresh = file.refresh;
  const refreshFile = useEffectEvent(() => refresh());
  // oxlint-disable-next-line react/exhaustive-effect-dependencies, t3code/no-unreasoned-state-sync -- rereads the agent-written circuit file after a workspace mutation
  useEffect(() => refreshFile(), [props.workspaceMutationId]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the rendered circuit in step with an agent editing the file outside this panel
  useEffect(() => {
    if (!props.visible || props.workspaceRoot === undefined) return;
    const timer = window.setInterval(() => refreshFile(), 3000);
    return () => window.clearInterval(timer);
  }, [props.visible, props.workspaceRoot]);
  const source = file.data?.contents ?? null;
  const evaluation = useCircuitEvaluation({
    source,
    entrypoint: CIRCUIT_FILE_PATH,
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
      codeSource={source === null ? null : { path: CIRCUIT_FILE_PATH, source }}
      circuitJson={evaluation.circuitJson}
      circuitError={evaluation.error}
      circuitWarnings={circuitWarnings}
      evaluating={evaluation.status === "running"}
    />
  );
}
