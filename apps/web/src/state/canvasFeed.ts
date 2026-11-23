import type { CanvasDocument, CanvasOperation, CanvasStreamEvent } from "@t3tools/contracts";

/**
 * A subscription's snapshot plus every operation since it. The panel resets to `base` and replays
 * `operations`, so two stream values React coalesces into one render cannot drop a part of the
 * design.
 */
export interface CanvasFeed {
  readonly generation: number;
  readonly base: CanvasDocument;
  readonly operations: ReadonlyArray<CanvasOperation>;
}

const EMPTY_CANVAS_DOCUMENT: CanvasDocument = { revision: 0, parts: [], wires: [] };

export const EMPTY_CANVAS_FEED: CanvasFeed = {
  generation: 0,
  base: EMPTY_CANVAS_DOCUMENT,
  operations: [],
};

export function foldCanvasFeed(feed: CanvasFeed, event: CanvasStreamEvent): CanvasFeed {
  if (event.type === "snapshot") {
    return { generation: feed.generation + 1, base: event.document, operations: [] };
  }
  return {
    ...feed,
    operations: [...feed.operations, ...event.operations],
  };
}

/** Canonical key for a wire, so a pair is the same whichever way it was written. */
export function canvasWireKey(from: string, to: string): string {
  return from < to ? `${from}|${to}` : `${to}|${from}`;
}

/**
 * The saved waypoint of every wire in the feed, in millimetres, keyed by `canvasWireKey`.
 * Replaying the operations in order leaves the latest bend for each pair.
 */
export function canvasFeedBends(feed: CanvasFeed): Record<string, { x: number; y: number }> {
  const bends: Record<string, { x: number; y: number }> = {};
  const set = (from: string, to: string, bend: { x: number; y: number } | undefined) => {
    const key = canvasWireKey(from, to);
    if (bend === undefined) delete bends[key];
    else bends[key] = bend;
  };
  for (const wire of feed.base.wires) set(wire.from, wire.to, wire.bend);
  for (const operation of feed.operations) {
    if (operation.type === "connect") set(operation.from, operation.to, operation.bend);
    else if (operation.type === "disconnect") set(operation.from, operation.to, undefined);
    else if (operation.type === "clear") {
      for (const key of Object.keys(bends)) delete bends[key];
    }
  }
  return bends;
}
