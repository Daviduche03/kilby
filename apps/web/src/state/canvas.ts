import { useAtomValue } from "@effect/atom-react";
import { createEnvironmentRpcSubscriptionAtomFamily } from "@t3tools/client-runtime/state/runtime";
import { type CanvasStreamEvent, type ScopedThreadRef, WS_METHODS } from "@t3tools/contracts";
import * as Stream from "effect/Stream";
import { AsyncResult } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime";
import { EMPTY_CANVAS_FEED, foldCanvasFeed, type CanvasFeed } from "./canvasFeed";

const canvasStream = createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "environment-data:canvas",
  tag: WS_METHODS.subscribeCanvas,
  idleTtlMs: 0,
  // Each value carries the whole feed, so a coalesced render still replays every operation.
  transform: (events) =>
    events.pipe(
      Stream.scan(() => EMPTY_CANVAS_FEED, foldCanvasFeed),
      Stream.drop(1),
    ),
});

/** A second follower for the activity watcher, so the panel still receives its own snapshot. */
const canvasActivityStream = createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "environment-data:canvas:activity",
  tag: WS_METHODS.subscribeCanvas,
  idleTtlMs: 0,
});

export function useCanvasFeed(threadRef: ScopedThreadRef): CanvasFeed | null {
  const result = useAtomValue(
    canvasStream({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId },
    }),
  );
  return AsyncResult.isSuccess(result) ? result.value : null;
}

export function useCanvasActivity(threadRef: ScopedThreadRef): CanvasStreamEvent | null {
  const result = useAtomValue(
    canvasActivityStream({
      environmentId: threadRef.environmentId,
      input: { threadId: threadRef.threadId },
    }),
  );
  return AsyncResult.isSuccess(result) ? result.value : null;
}
