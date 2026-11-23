import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { cn } from "~/lib/utils";

import {
  parseRunFrameMessage,
  type RunFrameElementCounts,
  type RunFrameTab,
  type RunFrameViewerMessage,
  runFrameFilesProps,
  runFramePropsMessage,
  runFrameTabProps,
} from "./runframeMessages";
import { viewerFrame, type ViewerFrame } from "./viewerFrame";

/** The viewer answers from the app's own copy, so one that has not answered by now will not. */
const VIEWER_LOAD_TIMEOUT_MS = 30_000;

export interface RunFrameViewProps {
  /** The project's files, as path to text. A new map runs the circuit again. */
  readonly files: Record<string, string>;
  readonly mainComponentPath: string;
  readonly activeTab?: RunFrameTab;
  /**
   * Overrides the bundled frame. Tests and embeds use it; the app leaves it unset
   * and frames `public/tscircuit-viewer/frame.html`. Fixed for the component's
   * lifetime: remount to change it.
   */
  readonly frame?: ViewerFrame;
  readonly title?: string;
  readonly onReady?: () => void;
  readonly onRunStart?: () => void;
  readonly onRender?: (counts: RunFrameElementCounts) => void;
  readonly onRunComplete?: (failed: boolean, errorCount: number) => void;
  /** The circuit threw while running. */
  readonly onError?: (message: string) => void;
  readonly onTabChange?: (tab: string) => void;
  /** The viewer itself did not start, which is a fault in this app and not in the project. */
  readonly onLoadFailed?: () => void;
  readonly className?: string | undefined;
}

type Status = "loading" | "ready" | "failed";

/**
 * RunFrame, in a frame with no origin of its own. The project's code runs there,
 * never in the app's origin, and reaches this page only through postMessage.
 * Remount the component to retry a viewer that did not start.
 */
export function RunFrameView(props: RunFrameViewProps) {
  const gt = useGT();
  const frameRef = useRef<HTMLIFrameElement>(null);
  /** What the viewer last received, so a tab change does not run the files again. */
  const sentRef = useRef<{
    readonly files: Record<string, string>;
    readonly mainComponentPath: string;
  } | null>(null);
  /** Set by the first message, so an effect re-run cannot time a started viewer out. */
  const startedRef = useRef(false);
  const [status, setStatus] = useState<Status>("loading");
  const frame = props.frame ?? viewerFrame({ baseUrl: import.meta.env.BASE_URL });

  const receive = useEffectEvent((message: RunFrameViewerMessage) => {
    switch (message.kind) {
      case "ready":
        startedRef.current = true;
        setStatus("ready");
        props.onReady?.();
        return;
      case "run_started":
        props.onRunStart?.();
        return;
      case "circuit_rendered":
        props.onRender?.(message.counts);
        return;
      case "run_completed":
        props.onRunComplete?.(message.failed, message.errorCount);
        return;
      case "run_failed":
        props.onError?.(message.message);
        return;
      case "tab_requested":
        props.onTabChange?.(message.tab);
        return;
    }
  });

  const reportLoadFailed = useEffectEvent(() => props.onLoadFailed?.());

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the viewer frame's messages and gives up waiting for it after a timeout
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // In a browser the frame's origin is "null", so its window is what names it.
      if (event.source !== frameRef.current?.contentWindow) return;
      const message = parseRunFrameMessage(event.data);
      if (message !== null) receive(message);
    };
    window.addEventListener("message", onMessage);
    const timeout = window.setTimeout(() => {
      if (startedRef.current) return;
      setStatus("failed");
      reportLoadFailed();
    }, VIEWER_LOAD_TIMEOUT_MS);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(timeout);
    };
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- posts the files and the tab to the viewer frame, an external system
  useEffect(() => {
    if (status !== "ready") return;
    const viewer = frameRef.current?.contentWindow;
    if (!viewer) return;
    const sent = sentRef.current;
    const filesChanged =
      sent === null ||
      sent.files !== props.files ||
      sent.mainComponentPath !== props.mainComponentPath;
    if (filesChanged) {
      const runframeProps = runFrameFilesProps({
        files: props.files,
        mainComponentPath: props.mainComponentPath,
        ...(props.activeTab === undefined ? {} : { activeTab: props.activeTab }),
      });
      viewer.postMessage(runFramePropsMessage(runframeProps), frame.targetOrigin);
      sentRef.current = { files: props.files, mainComponentPath: props.mainComponentPath };
      return;
    }
    // The files go once: resending them would run the circuit again for a change of tab.
    if (props.activeTab === undefined) return;
    viewer.postMessage(runFramePropsMessage(runFrameTabProps(props.activeTab)), frame.targetOrigin);
  }, [status, props.files, props.mainComponentPath, props.activeTab, frame.targetOrigin]);

  return (
    <div
      className={cn("relative flex min-h-0 w-full flex-1", props.className)}
      data-runframe-view
      data-runframe-status={status}
    >
      <iframe
        ref={frameRef}
        src={frame.src}
        title={props.title ?? gt("Circuit preview")}
        sandbox={frame.sandbox}
        aria-busy={status === "loading"}
        className="min-h-0 w-full flex-1 border-0 bg-white"
      />
    </div>
  );
}
