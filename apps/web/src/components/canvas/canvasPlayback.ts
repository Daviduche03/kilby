import type { CanvasDocument, CanvasOperation } from "@t3tools/contracts";

import { canvasWireKey } from "~/state/canvasFeed";

import type { CanvasAction, CanvasDocument as LocalCanvasDocument } from "./canvasDocument";
import type { DesignPart } from "./sampleCircuit";

export interface CanvasPlaybackAnimation {
  readonly kind: "part" | "wire";
  readonly key: string;
}

export interface CanvasPlaybackStep {
  readonly actions: ReadonlyArray<CanvasAction>;
  readonly animation?: CanvasPlaybackAnimation;
  readonly animations?: ReadonlyArray<{
    readonly animation: CanvasPlaybackAnimation;
    readonly durationMs: number;
    readonly delayMs: number;
  }>;
  /** Clear the local document before anything else in this step. */
  readonly reset?: boolean;
  /** How long the drawing itself runs; the key leaves the animated set afterwards. */
  readonly durationMs: number;
  /** How long the next operation waits, so a batch cascades instead of snapping. */
  readonly gapMs: number;
}

const PART_DRAW_MS = 340;
const WIRE_DRAW_MS = 540;
const EDIT_MS = 120;
const REMOVE_MS = 80;

/**
 * A tool call often adds dozens of parts or wires at once. Apply each same-kind batch in one React
 * turn so the schematic routes the complete net once, while every symbol/wire still draws in.
 */
export function coalesceCanvasPlaybackSteps(
  steps: ReadonlyArray<CanvasPlaybackStep>,
): CanvasPlaybackStep[] {
  const result: CanvasPlaybackStep[] = [];
  for (let index = 0; index < steps.length;) {
    const first = steps[index]!;
    if (first.animation === undefined || first.reset === true) {
      result.push(first);
      index += 1;
      continue;
    }
    const kind = first.animation.kind;
    const batch = [first];
    let next = index + 1;
    while (
      next < steps.length &&
      steps[next]!.animation?.kind === kind &&
      steps[next]!.reset !== true
    ) {
      batch.push(steps[next]!);
      next += 1;
    }
    if (batch.length === 1) {
      result.push(first);
    } else {
      const animations = batch.flatMap((step, batchIndex) =>
        step.animation === undefined
          ? (step.animations ?? [])
          : [
              {
                animation: step.animation,
                durationMs: step.durationMs,
                delayMs: batchIndex * 70,
              },
            ],
      );
      result.push({
        actions: batch.flatMap((step) => step.actions),
        animations,
        durationMs: Math.max(...animations.map((entry) => entry.delayMs + entry.durationMs)),
        gapMs: first.gapMs,
      });
    }
    index = next;
  }
  return result;
}

export { canvasWireKey };

export function toLocalCanvasDocument(document: CanvasDocument): LocalCanvasDocument {
  return {
    parts: document.parts.map((part): DesignPart => ({
      ref: part.ref,
      value: part.value,
      symbol: part.symbol,
      x: part.x,
      y: part.y,
      ...(part.rotation === undefined ? {} : { rotation: part.rotation }),
      pins: part.pins.map((pin, index) => ({
        name: pin.name,
        number: pin.number ?? index + 1,
        x: pin.x,
        y: pin.y,
        facing: pin.facing,
      })),
    })),
    wires: document.wires.map((wire) => [wire.from, wire.to] as const),
  };
}

/** What one server operation becomes locally, and how it should be drawn in. */
export function canvasPlaybackStep(operation: CanvasOperation): CanvasPlaybackStep {
  switch (operation.type) {
    case "add":
      return {
        actions: [
          {
            type: "place",
            part: toLocalCanvasDocument({ revision: 0, parts: [operation.part], wires: [] })
              .parts[0]!,
          },
        ],
        animation: { kind: "part", key: operation.part.ref },
        durationMs: PART_DRAW_MS,
        gapMs: 190,
      };
    case "connect":
      return {
        actions: [{ type: "wire", from: operation.from, to: operation.to }],
        animation: { kind: "wire", key: canvasWireKey(operation.from, operation.to) },
        durationMs: WIRE_DRAW_MS,
        gapMs: 200,
      };
    case "disconnect":
      return {
        actions: [{ type: "unwire", from: operation.from, to: operation.to }],
        durationMs: 0,
        gapMs: REMOVE_MS,
      };
    case "update": {
      const actions: CanvasAction[] = [];
      if (operation.x !== undefined && operation.y !== undefined) {
        actions.push({ type: "move", ref: operation.ref, x: operation.x, y: operation.y });
      }
      if (operation.rotation !== undefined) {
        actions.push({
          type: "setRotation",
          ref: operation.ref,
          rotation: operation.rotation,
        });
      }
      if (operation.value !== undefined) {
        actions.push({ type: "setValue", ref: operation.ref, value: operation.value });
      }
      return { actions, durationMs: 0, gapMs: EDIT_MS };
    }
    case "remove":
      return {
        actions: [{ type: "deletePart", ref: operation.ref }],
        durationMs: 0,
        gapMs: REMOVE_MS,
      };
    case "clear":
      return { actions: [], reset: true, durationMs: 0, gapMs: 0 };
  }
}
