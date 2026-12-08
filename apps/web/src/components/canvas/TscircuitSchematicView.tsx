import type { AnyCircuitElement } from "circuit-json";
import { useGT } from "gt-react";
import { Suspense, lazy, memo, useEffect, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";

// tscircuit's schematic is a light drawing sheet (like KiCad), so it stays legible on a dark app.
const SCHEMATIC_COLORS = {
  schematic: {
    background: "#ffffff",
    sheet_background: "#ffffff",
    component_body: "#fff4c2",
    component_outline: "#8b1a1a",
    wire: "#0b7a4b",
    bus: "#0b7a4b",
    pin: "#8b1a1a",
    pin_name: "#333333",
    pin_number: "#333333",
    reference: "#333333",
    value: "#333333",
    net_name: "#333333",
    fields: "#333333",
    label_global: "#333333",
    label_local: "#333333",
    label_hier: "#333333",
    junction: "#0b7a4b",
    bus_junction: "#0b7a4b",
    no_connect: "#333333",
    note: "#333333",
    grid: "#e5e5e5",
    sheet: "#bbbbbb",
    worksheet: "#bbbbbb",
    cursor: "#333333",
  },
} as const;

const NET_HOVER_COMPONENT_LIMIT = 40;

function exceedsHoverComponentLimit(circuitJson: readonly AnyCircuitElement[]): boolean {
  let count = 0;
  for (const element of circuitJson) {
    if (element.type === "schematic_component") {
      count += 1;
      if (count > NET_HOVER_COMPONENT_LIMIT) return true;
    }
  }
  return false;
}

const SchematicViewer = lazy(() =>
  import("@tscircuit/schematic-viewer").then((module) => ({
    default: module.SchematicViewer,
  })),
);

/** The viewer rebuilds its whole SVG for every measured width, so settle the size after a drag. */
const RESIZE_SETTLE_MS = 120;

function useSettledSize(elementRef: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the settled viewer size in step with window resize and sidebar drags, then releases the observer on unmount
  useEffect(() => {
    const element = elementRef.current;
    if (element === null) return;
    let timer: number | null = null;
    // A sidebar drag changes the stage every frame; defer the viewer resize until the pointer is up.
    let pointerDown = false;
    const onPointerDown = () => {
      pointerDown = true;
    };
    const onPointerUp = () => {
      pointerDown = false;
      schedule();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerUp, true);
    const read = () => {
      const rect = element.getBoundingClientRect();
      const next = { width: Math.round(rect.width), height: Math.round(rect.height) };
      setSize((current) =>
        current.width === next.width && current.height === next.height ? current : next,
      );
    };
    const schedule = () => {
      if (pointerDown) return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(read, RESIZE_SETTLE_MS);
    };
    read();
    const disconnect = observeResize(element, schedule);
    return () => {
      disconnect();
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("pointercancel", onPointerUp, true);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [elementRef]);
  return size;
}

export const TscircuitSchematicView = memo(function TscircuitSchematicView(props: {
  circuitJson: readonly AnyCircuitElement[];
}) {
  const gt = useGT();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const size = useSettledSize(containerRef);
  const containerStyle = { height: size.height, width: size.width, backgroundColor: "#ffffff" };
  const netHoverHighlightEnabled = !exceedsHoverComponentLimit(props.circuitJson);
  return (
    <div
      ref={containerRef}

      className="relative flex size-full items-center justify-center overflow-hidden bg-white"
    >
      {size.width > 0 && size.height > 0 ? (
        <Suspense
          fallback={
            <div className="flex size-full items-center justify-center bg-background text-xs text-muted-foreground">
              {gt("Loading schematic…")}
            </div>
          }
        >
          <SchematicViewer
            circuitJson={props.circuitJson as never}
            containerStyle={containerStyle}
            colorOverrides={SCHEMATIC_COLORS}
            netHoverHighlightEnabled={netHoverHighlightEnabled}
            searchEnabled
          />
        </Suspense>
      ) : null}
    </div>
  );
});
