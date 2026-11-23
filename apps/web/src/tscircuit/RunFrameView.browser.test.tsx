import { expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";
import { RunFrameView } from "./RunFrameView";
import type { ViewerFrame } from "./viewerFrame";

/**
 * A frame that speaks RunFrame's side of the protocol: it announces itself until
 * it gets props, and echoes each props message back so the test can read it.
 */
const FRAME_HTML = `<!doctype html>
<script>
  const announce = () =>
    window.parent.postMessage(
      {
        runframe_type: "runframe_ready_to_receive",
        runframe_capabilities: ["show_header", "active_tab", "render_events"],
      },
      "*",
    );
  const timer = setInterval(announce, 10);
  window.addEventListener("message", (event) => {
    const props = event.data?.runframe_props;
    if (props === null || typeof props !== "object") return;
    clearInterval(timer);
    window.parent.postMessage(
      {
        runframe_type: "runframe_event",
        runframe_event: { type: "error", error_message: JSON.stringify(props) },
      },
      "*",
    );
  });
</script>`;

const FRAME: ViewerFrame = {
  src: `data:text/html,${encodeURIComponent(FRAME_HTML)}`,
  sandbox: "allow-scripts",
  targetOrigin: "*",
};
const FILES = { "main.tsx": "export default () => <board />" };

it("mounts the sandboxed frame, sends the files once, then only the tab", async () => {
  const props: unknown[] = [];
  const onError = (message: string) => props.push(JSON.parse(message));
  await using screen = await render(
    <RunFrameView
      frame={FRAME}
      files={FILES}
      mainComponentPath="main.tsx"
      activeTab="pcb"
      onError={onError}
    />,
  );

  const frame = screen.getByTitle("Circuit preview");
  await expect.element(frame).toHaveAttribute("sandbox", "allow-scripts");
  await vi.waitFor(() => expect(props).toHaveLength(1));
  expect(props[0]).toMatchObject({
    fsMap: FILES,
    mainComponentPath: "main.tsx",
    activeTab: "pcb",
  });

  // The same files come again with the component, so only the tab is sent.
  await screen.rerender(
    <RunFrameView
      frame={FRAME}
      files={FILES}
      mainComponentPath="main.tsx"
      activeTab="schematic"
      onError={onError}
    />,
  );
  await vi.waitFor(() => expect(props).toHaveLength(2));
  expect(props[1]).toEqual({ activeTab: "schematic" });
});
