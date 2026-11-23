import { useEffect, useRef } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts";

import { useRightPanelStore } from "../../rightPanelStore";
import { useCanvasActivity } from "../../state/canvas";

/**
 * Opens the Canvas the first time an agent draws on this thread in this session, so the user
 * watches the circuit appear instead of finding it later. Closing it stays closed.
 */
export function CanvasAgentActivityWatcher(props: { readonly threadRef: ScopedThreadRef }) {
  const frame = useCanvasActivity(props.threadRef);
  const openedForRef = useRef<string | null>(null);
  const threadKey = `${props.threadRef.environmentId}:${props.threadRef.threadId}`;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reacts to agent operations arriving on the canvas stream by opening its panel
  useEffect(() => {
    if (frame?.type !== "operations" || frame.operations.length === 0) return;
    // A clear starts a new design, so let the next drawing open the panel again.
    if (frame.operations.some((operation) => operation.type === "clear")) {
      openedForRef.current = null;
    }
    if (openedForRef.current === threadKey) return;
    openedForRef.current = threadKey;
    useRightPanelStore.getState().open(props.threadRef, "canvas");
  }, [frame, props.threadRef, threadKey]);

  return null;
}
