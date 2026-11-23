import { useEffect, useRef, useState } from "react";

import type { CanvasAction, CanvasDocument as LocalCanvasDocument } from "./canvasDocument";
import { emptyCanvasDocument } from "./canvasDocument";
import {
  canvasPlaybackStep,
  canvasWireKey,
  coalesceCanvasPlaybackSteps,
  toLocalCanvasDocument,
  type CanvasPlaybackStep,
} from "./canvasPlayback";
import type { CanvasFeed } from "~/state/canvasFeed";

export interface CanvasPlayback {
  readonly drawingParts: ReadonlySet<string>;
  readonly drawingWires: ReadonlySet<string>;
}

const SNAPSHOT_DRAW_MS = 660;

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Plays the operations an agent sends one at a time, so a batch of wires draws across the sheet
 * instead of appearing all at once. Snapshots and reduced motion apply instantly.
 */
export function useCanvasPlayback(input: {
  readonly feed: CanvasFeed | null;
  readonly onApply: (action: CanvasAction) => void;
  readonly onReset: (document: LocalCanvasDocument) => void;
}): CanvasPlayback {
  const [drawingParts, setDrawingParts] = useState<ReadonlySet<string>>(() => new Set());
  const [drawingWires, setDrawingWires] = useState<ReadonlySet<string>>(() => new Set());
  const queueRef = useRef<CanvasPlaybackStep[]>([]);
  const lastGenerationRef = useRef(-1);
  const appliedOperationsRef = useRef(0);
  const pumpTimerRef = useRef<number | null>(null);
  const removalTimersRef = useRef<Set<number>>(new Set());
  const mountedRef = useRef(true);
  const onApplyRef = useRef(input.onApply);
  const onResetRef = useRef(input.onReset);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps playback timers calling the current callbacks without capturing render state
  useEffect(() => {
    onApplyRef.current = input.onApply;
    onResetRef.current = input.onReset;
  }, [input.onApply, input.onReset]);

  const markAnimation = (
    animation: NonNullable<CanvasPlaybackStep["animation"]>,
    durationMs: number,
    delayMs = 0,
  ) => {
    const key = animation.key;
    if (animation.kind === "part") {
      setDrawingParts((current) => new Set(current).add(key));
    } else {
      setDrawingWires((current) => new Set(current).add(key));
    }
    const timer = window.setTimeout(
      () => {
        removalTimersRef.current.delete(timer);
        if (!mountedRef.current) return;
        if (animation.kind === "part") {
          setDrawingParts((current) => {
            if (!current.has(key)) return current;
            const next = new Set(current);
            next.delete(key);
            return next;
          });
        } else {
          setDrawingWires((current) => {
            if (!current.has(key)) return current;
            const next = new Set(current);
            next.delete(key);
            return next;
          });
        }
      },
      durationMs + delayMs + 40,
    );
    removalTimersRef.current.add(timer);
  };

  const pump = () => {
    if (!mountedRef.current) return;
    pumpTimerRef.current = null;
    const step = queueRef.current.shift();
    if (step === undefined) return;
    if (step.reset === true) {
      onResetRef.current(emptyCanvasDocument());
      setDrawingParts(new Set());
      setDrawingWires(new Set());
    } else {
      for (const action of step.actions) onApplyRef.current(action);
      if (step.animation !== undefined) {
        markAnimation(step.animation, step.durationMs);
      }
      for (const entry of step.animations ?? []) {
        markAnimation(entry.animation, entry.durationMs, entry.delayMs);
      }
    }
    if (queueRef.current.length === 0) return;
    pumpTimerRef.current = window.setTimeout(pump, step.gapMs);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an Effect stream delivers agent operations, which this queue replays at a drawable pace
  useEffect(() => {
    const feed = input.feed;
    if (feed === null) return;

    if (feed.generation !== lastGenerationRef.current) {
      lastGenerationRef.current = feed.generation;
      appliedOperationsRef.current = 0;
      queueRef.current = [];
      if (pumpTimerRef.current !== null) {
        window.clearTimeout(pumpTimerRef.current);
        pumpTimerRef.current = null;
      }
      for (const timer of removalTimersRef.current) window.clearTimeout(timer);
      removalTimersRef.current.clear();

      const local = toLocalCanvasDocument(feed.base);
      onResetRef.current(local);
      // A snapshot still draws in, so opening the panel mid-design never shows a circuit that
      // simply appeared. The keys leave the sets after the same durations as a live operation.
      const partKeys = local.parts.map((part) => part.ref);
      const wireKeys = local.wires.map(([from, to]) => canvasWireKey(from, to));
      setDrawingParts(new Set(partKeys));
      setDrawingWires(new Set(wireKeys));
      const timer = window.setTimeout(() => {
        removalTimersRef.current.delete(timer);
        if (!mountedRef.current) return;
        setDrawingParts((current) => {
          const next = new Set(current);
          for (const key of partKeys) next.delete(key);
          return next;
        });
        setDrawingWires((current) => {
          const next = new Set(current);
          for (const key of wireKeys) next.delete(key);
          return next;
        });
      }, SNAPSHOT_DRAW_MS);
      removalTimersRef.current.add(timer);
    }

    // The feed keeps every operation since its snapshot, so a coalesced render still catches up.
    const pending = feed.operations.slice(appliedOperationsRef.current);
    appliedOperationsRef.current = feed.operations.length;
    if (pending.length === 0) return;

    const steps = coalesceCanvasPlaybackSteps(pending.map(canvasPlaybackStep));
    if (prefersReducedMotion()) {
      for (const step of steps) {
        if (step.reset === true) onResetRef.current(emptyCanvasDocument());
        else for (const action of step.actions) onApplyRef.current(action);
      }
      return;
    }

    queueRef.current.push(...steps);
    if (pumpTimerRef.current === null) pump();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- only a new feed value should replay operations, not a new callback identity
  }, [input.feed]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the playback timers until unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pumpTimerRef.current !== null) window.clearTimeout(pumpTimerRef.current);
      for (const timer of removalTimersRef.current) window.clearTimeout(timer);
      removalTimersRef.current.clear();
    };
  }, []);

  return { drawingParts, drawingWires };
}
