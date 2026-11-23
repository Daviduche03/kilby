import { describe, expect, it } from "vite-plus/test";

import {
  parseRunFrameMessage,
  runFrameFilesProps,
  runFramePropsMessage,
  runFrameTabProps,
} from "./runframeMessages";

describe("parseRunFrameMessage", () => {
  it("is ready only for a RunFrame that takes the app's tab and reports its renders", () => {
    expect(
      parseRunFrameMessage({
        runframe_type: "runframe_ready_to_receive",
        runframe_capabilities: ["show_header", "active_tab", "render_events"],
      }),
    ).toEqual({ kind: "ready" });
    expect(parseRunFrameMessage({ runframe_type: "runframe_ready_to_receive" })).toBeNull();
    expect(
      parseRunFrameMessage({
        runframe_type: "runframe_ready_to_receive",
        runframe_capabilities: ["render_events"],
      }),
    ).toBeNull();
  });

  it("reads the viewer's events", () => {
    expect(
      parseRunFrameMessage({
        runframe_type: "runframe_event",
        runframe_event: { type: "render_started" },
      }),
    ).toEqual({ kind: "run_started" });
    expect(
      parseRunFrameMessage({
        runframe_type: "runframe_event",
        runframe_event: { type: "error", error_message: "Unexpected token" },
      }),
    ).toEqual({ kind: "run_failed", message: "Unexpected token" });
    expect(
      parseRunFrameMessage({
        runframe_type: "runframe_event",
        runframe_event: {
          type: "circuit_json_changed",
          circuit_json_element_counts: { pcb_board: 1, bogus: "2" },
        },
      }),
    ).toEqual({ kind: "circuit_rendered", counts: { pcb_board: 1 } });
    expect(
      parseRunFrameMessage({
        runframe_type: "runframe_event",
        runframe_event: { type: "run_completed", has_execution_error: true, error_count: 0 },
      }),
    ).toEqual({ kind: "run_completed", failed: true, errorCount: 0 });
    expect(
      parseRunFrameMessage({
        runframe_type: "runframe_event",
        runframe_event: { type: "active_tab_changed", tab: "schematic" },
      }),
    ).toEqual({ kind: "tab_requested", tab: "schematic" });
  });

  it.each([null, "ready", [], {}, { runframe_type: "runframe_event" }, { type: "other" }])(
    "ignores %j",
    (data) => {
      expect(parseRunFrameMessage(data)).toBeNull();
    },
  );
});

describe("viewer props", () => {
  it("sends the files once, with the tab", () => {
    const files = { "index.tsx": "x" };
    expect(
      runFrameFilesProps({ files, mainComponentPath: "index.tsx", activeTab: "pcb" }),
    ).toMatchObject({
      fsMap: files,
      mainComponentPath: "index.tsx",
      showHeader: false,
      hideSchematicInAnalogSimulation: true,
      activeTab: "pcb",
    });
  });

  it("leaves the tab out of the props when the app has none to ask for", () => {
    expect(
      runFrameFilesProps({ files: { "index.tsx": "x" }, mainComponentPath: "index.tsx" }),
    ).not.toHaveProperty("activeTab");
  });

  it("changes only the tab", () => {
    expect(runFrameTabProps("cad")).toEqual({ activeTab: "cad" });
  });

  it("wraps props in the message RunFrame listens for", () => {
    expect(runFramePropsMessage({ activeTab: "cad" })).toEqual({
      runframe_type: "runframe_props_changed",
      runframe_props: { activeTab: "cad" },
    });
  });
});
