import { msg } from "gt-react";

import { m } from "~/i18n/messages";

/** The RunFrame tabs this app opens. */
export type RunFrameTab = "schematic" | "pcb" | "cad";

/** How many elements of each type the rendered circuit has, as the viewer reports it. */
export type RunFrameElementCounts = Readonly<Record<string, number>>;

/** What the viewer frame tells the app. Null for a message that is not one of these. */
export type RunFrameViewerMessage =
  | { readonly kind: "ready" }
  | { readonly kind: "run_started" }
  | { readonly kind: "circuit_rendered"; readonly counts: RunFrameElementCounts }
  | {
      readonly kind: "run_completed";
      readonly failed: boolean;
      readonly errorCount: number;
    }
  | { readonly kind: "run_failed"; readonly message: string }
  | { readonly kind: "tab_requested"; readonly tab: string };

/** What a page around RunFrame needs of it. `syncTscircuitViewer` checks the bundled copy has them. */
const REQUIRED_CAPABILITIES = ["show_header", "active_tab", "render_events"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readCounts(value: unknown): RunFrameElementCounts {
  const counts: Record<string, number> = {};
  if (!isRecord(value)) return counts;
  for (const [type, count] of Object.entries(value)) {
    if (typeof count === "number" && Number.isFinite(count)) counts[type] = count;
  }
  return counts;
}

/** RunFrame's "props from parent" mode, which is how the page hands it the project's files. */
export function parseRunFrameMessage(data: unknown): RunFrameViewerMessage | null {
  if (!isRecord(data)) return null;
  if (data.runframe_type === "runframe_ready_to_receive") {
    const capabilities = Array.isArray(data.runframe_capabilities)
      ? data.runframe_capabilities
      : [];
    return REQUIRED_CAPABILITIES.every((name) => capabilities.includes(name))
      ? { kind: "ready" }
      : null;
  }
  if (data.runframe_type !== "runframe_event") return null;
  const event = data.runframe_event;
  if (!isRecord(event)) return null;
  switch (event.type) {
    case "render_started":
      return { kind: "run_started" };
    case "circuit_json_changed":
    case "render_finished":
      return { kind: "circuit_rendered", counts: readCounts(event.circuit_json_element_counts) };
    case "run_completed":
      return {
        kind: "run_completed",
        failed: event.has_execution_error === true,
        errorCount:
          typeof event.error_count === "number" && Number.isFinite(event.error_count)
            ? event.error_count
            : 0,
      };
    case "error":
      return {
        kind: "run_failed",
        message:
          typeof event.error_message === "string" ? event.error_message : m(msg("Unknown error")),
      };
    case "active_tab_changed":
      return typeof event.tab === "string" ? { kind: "tab_requested", tab: event.tab } : null;
    default:
      return null;
  }
}

/**
 * The props that put a project's files on the viewer. The viewer runs the files
 * again only when they change, so a tab change is sent on its own.
 */
export function runFrameFilesProps(input: {
  readonly files: Record<string, string>;
  readonly mainComponentPath: string;
  readonly activeTab?: RunFrameTab;
}): Record<string, unknown> {
  return {
    fsMap: input.files,
    mainComponentPath: input.mainComponentPath,
    showHeader: false,
    showRunButton: false,
    showFileMenu: false,
    showToggleFullScreen: false,
    hideSchematicInAnalogSimulation: true,
    ...(input.activeTab === undefined ? {} : { activeTab: input.activeTab }),
  };
}

/** The props that put a tab on the viewer without running its files again. */
export function runFrameTabProps(activeTab: RunFrameTab): Record<string, unknown> {
  return { activeTab };
}

/** The message RunFrame listens for in "props from parent" mode. */
export function runFramePropsMessage(runframeProps: Record<string, unknown>): {
  readonly runframe_type: "runframe_props_changed";
  readonly runframe_props: Record<string, unknown>;
} {
  return { runframe_type: "runframe_props_changed", runframe_props: runframeProps };
}
