import type { AnyCircuitElement } from "circuit-json";
import { msg, useMessages } from "gt-react";
import { Suspense, lazy } from "react";

const LOADING_BOARD = msg("Loading board…");

const PCBViewer = lazy(() =>
  import("@tscircuit/pcb-viewer").then((module) => ({ default: module.PCBViewer })),
);

export function TscircuitPcbView(props: {
  circuitJson: readonly AnyCircuitElement[];
  height: number;
}) {
  const messages = useMessages();
  return (
    <Suspense
      fallback={
        <div className="flex size-full items-center justify-center bg-background text-xs text-muted-foreground">
          {messages(LOADING_BOARD)}
        </div>
      }
    >
      {/* PCBViewer sizes its canvas from its measured parent, so it needs a box to fill. */}
      <div className="size-full min-w-0">
        <PCBViewer
          circuitJson={props.circuitJson as never}
          height={props.height}
          renderer="canvas"
          focusOnHover
        />
      </div>
    </Suspense>
  );
}
