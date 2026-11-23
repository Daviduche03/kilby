import type { CanvasDocument } from "@t3tools/contracts";
import { canvasDocumentToTscircuitTsx } from "@t3tools/shared/circuitCodec";
import { useState } from "react";
import { useGT } from "gt-react";

import { RunFrameView } from "~/tscircuit/RunFrameView";

/**
 * The rendered schematic: the same canvas circuit, emitted as tscircuit TSX and
 * executed by RunFrame. There is no user-facing conversion step.
 */
export function CanvasRunFrameView(props: {
  document: CanvasDocument;
  /** The project's tscircuit file when it exists; otherwise the canvas becomes TSX. */
  source?: string;
  filePath?: string;
  activeTab?: "schematic" | "pcb" | "cad";
  className?: string;
}) {
  const gt = useGT();
  const [error, setError] = useState<string | null>(null);
  const [runFailure, setRunFailure] = useState<{ readonly count: number } | null>(null);
  const filePath = props.filePath ?? "index.circuit.tsx";
  const source = props.source ?? canvasDocumentToTscircuitTsx(props.document);
  const files = { [filePath]: source };

  if (error !== null) {
    return (
      <div className="flex size-full flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="text-sm font-medium">{gt("The circuit did not render.")}</p>
        <p className="max-w-md font-mono text-xs text-muted-foreground">{error}</p>
      </div>
    );
  }

  return (
    <div className="relative size-full">
      <RunFrameView
        files={files}
        mainComponentPath={filePath}
        activeTab={props.activeTab ?? "schematic"}
        title={gt("Circuit preview")}
        {...(props.className === undefined ? {} : { className: props.className })}
        onRunStart={() => setRunFailure(null)}
        onRunComplete={(failed, errorCount) => setRunFailure(failed ? { count: errorCount } : null)}
        onError={(message) => setError(message)}
      />
      {runFailure !== null ? (
        <div className="absolute top-3 right-3 z-10 rounded-md border border-warning/40 bg-warning-surface px-2 py-1 text-2xs text-warning-foreground shadow-sm">
          {gt("{count} circuit errors", { count: runFailure.count })}
        </div>
      ) : null}
    </div>
  );
}
