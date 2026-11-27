import type { EnvironmentId } from "@kilby/contracts";
import { useEffect, useState } from "react";

import { warmCircuitViewers } from "~/circuit/preloadCircuitViewers";
import { prewarmCircuitEvaluation } from "~/circuit/useCircuitEvaluation";
import { useProjectFileQuery } from "~/components/files/projectFilesQueryState";
import { readStoredCircuitSheet, toEvaluationEntrypoint, useCircuitFiles } from "./circuitFiles";

let schematicWarmed = false;

function warmSchematic() {
  if (schematicWarmed) return;
  schematicWarmed = true;
  void import("@tscircuit/schematic-viewer").catch(() => undefined);
}

/**
 * Starts the circuit evaluator and the schematic chunk once the thread is idle. It is mounted only
 * for the active thread with a workspace, never at app boot, and the evaluation runs in its worker.
 */
export function CircuitPrewarm(props: { environmentId: EnvironmentId; workspaceRoot: string }) {
  const [idle, setIdle] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- defers warming until the app is idle
  useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(() => setIdle(true), { timeout: 2_500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(() => setIdle(true), 500);
    return () => window.clearTimeout(id);
  }, []);

  return idle ? (
    <CircuitPrewarmInner environmentId={props.environmentId} workspaceRoot={props.workspaceRoot} />
  ) : null;
}

function CircuitPrewarmInner(props: { environmentId: EnvironmentId; workspaceRoot: string }) {
  const { files } = useCircuitFiles(props.environmentId, props.workspaceRoot);
  const stored = readStoredCircuitSheet(props.environmentId, props.workspaceRoot);
  const path = files.find((file) => file.path === stored)?.path ?? files[0]?.path ?? null;
  const file = useProjectFileQuery(props.environmentId, props.workspaceRoot, path, path !== null);
  const source = file.data?.contents ?? null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- warms the eval cache from the saved circuit file
  useEffect(() => {
    if (path === null || source === null || source.trim() === "") return;
    warmSchematic();
    warmCircuitViewers();
    prewarmCircuitEvaluation(source, toEvaluationEntrypoint(path));
  }, [path, source]);

  return null;
}
