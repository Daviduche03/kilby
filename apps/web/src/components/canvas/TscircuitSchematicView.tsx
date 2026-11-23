import type { AnyCircuitElement } from "circuit-json";
import { useGT } from "gt-react";
import { Suspense, lazy } from "react";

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

const SchematicViewer = lazy(() =>
  import("@tscircuit/schematic-viewer").then((module) => ({
    default: module.SchematicViewer,
  })),
);

export function TscircuitSchematicView(props: {
  circuitJson: readonly AnyCircuitElement[];
  height: number;
}) {
  const gt = useGT();
  return (
    <Suspense
      fallback={
        <div className="flex size-full items-center justify-center bg-background text-xs text-muted-foreground">
          {gt("Loading schematic…")}
        </div>
      }
    >
      <SchematicViewer
        circuitJson={props.circuitJson as never}
        containerStyle={{ height: props.height, width: "100%", backgroundColor: "#ffffff" }}
        colorOverrides={SCHEMATIC_COLORS}
        searchEnabled
      />
    </Suspense>
  );
}
