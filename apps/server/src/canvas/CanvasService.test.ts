import { describe, expect, it } from "@effect/vitest";
import { ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as PubSub from "effect/PubSub";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import * as CanvasService from "./CanvasService.ts";

const threadId = ThreadId.make("thread:canvas");
const otherThreadId = ThreadId.make("thread:canvas-other");

const provide = <A, E>(effect: Effect.Effect<A, E, CanvasService.CanvasService | Scope.Scope>) =>
  effect.pipe(Effect.scoped, Effect.provide(CanvasService.layer));

describe("CanvasService", () => {
  it.effect("starts empty and keeps a revision per thread", () =>
    provide(
      Effect.gen(function* () {
        const service = yield* CanvasService.CanvasService;
        expect(yield* service.snapshot(threadId)).toEqual({
          revision: 0,
          parts: [],
          wires: [],
        });
        const added = yield* service.add(threadId, [
          { symbol: "resistor_right", x: 0, y: 0 },
          { symbol: "capacitor_up", x: 12.7, y: 0 },
        ]);
        expect(added.parts.map((part) => part.ref)).toEqual(["R1", "C1"]);
        expect(added.parts[0]?.pins.map((pin) => pin.name)).toEqual(["1", "2"]);
        expect(yield* service.snapshot(threadId)).toMatchObject({ revision: 1 });
        expect(yield* service.snapshot(otherThreadId)).toMatchObject({ revision: 0 });
      }),
    ),
  );

  it.effect("assigns reading-order positions and generic box pins", () =>
    provide(
      Effect.gen(function* () {
        const service = yield* CanvasService.CanvasService;
        const added = yield* service.add(threadId, [
          { symbol: "", value: "TPS62130", pins: ["VIN", "EN", "SW", "VOS", "PGND"] },
        ]);
        const part = added.parts[0]!;
        expect(part.ref).toBe("U1");
        expect(part.symbol).toBe("");
        expect(part.x).toBe(-49.53);
        expect(part.y).toBe(30.48);
        expect(part.pins).toMatchObject([
          { name: "VIN", facing: "left" },
          { name: "EN", facing: "left" },
          { name: "SW", facing: "left" },
          { name: "VOS", facing: "right" },
          { name: "PGND", facing: "right" },
        ]);
      }),
    ),
  );

  it.effect("wires pins once, draws each connection in order, and rejects unknown pins", () =>
    provide(
      Effect.gen(function* () {
        const service = yield* CanvasService.CanvasService;
        yield* service.add(threadId, [
          { symbol: "resistor_right", ref: "R1" },
          { symbol: "capacitor_up", ref: "C1" },
        ]);
        const subscription = yield* service.subscribe(threadId);
        const document = yield* service.connect(threadId, [
          { from: "R1.1", to: "C1.1" },
          { from: "R1.1", to: "C1.2" },
          { from: "C1.2", to: "R1.1" },
        ]);
        expect(document.wires).toEqual([
          { from: "R1.1", to: "C1.1" },
          { from: "R1.1", to: "C1.2" },
        ]);
        const event = yield* PubSub.take(subscription);
        expect(event).toMatchObject({
          type: "operations",
          operations: [
            { type: "connect", from: "R1.1", to: "C1.1" },
            { type: "connect", from: "R1.1", to: "C1.2" },
          ],
        });
        const error = yield* service
          .connect(threadId, [{ from: "R1.9", to: "C1.1" }])
          .pipe(Effect.flip);
        expect(error.message).toContain("R1.9");
      }),
    ),
  );

  it.effect("edits, disconnects and removes parts, pruning their wires", () =>
    provide(
      Effect.gen(function* () {
        const service = yield* CanvasService.CanvasService;
        yield* service.add(threadId, [
          { symbol: "resistor_right", ref: "R1" },
          { symbol: "capacitor_up", ref: "C1" },
        ]);
        yield* service.connect(threadId, [{ from: "R1.1", to: "C1.1" }]);
        const moved = yield* service.update(threadId, {
          edits: [{ ref: "R1", x: 5, y: 6, value: "4.7 kΩ" }],
          remove: [],
          disconnect: [],
        });
        expect(moved.parts.find((part) => part.ref === "R1")).toMatchObject({
          x: 5.08,
          y: 6.35,
          value: "4.7 kΩ",
        });
        const disconnected = yield* service.update(threadId, {
          edits: [],
          remove: [],
          disconnect: [{ from: "R1.1", to: "C1.1" }],
        });
        expect(disconnected.wires).toEqual([]);
        yield* service.connect(threadId, [{ from: "R1.1", to: "C1.1" }]);
        const removed = yield* service.update(threadId, {
          edits: [],
          remove: ["C1"],
          disconnect: [],
        });
        expect(removed.parts.map((part) => part.ref)).toEqual(["R1"]);
        expect(removed.wires).toEqual([]);
      }),
    ),
  );

  it.effect("clears once, and only emits when something was drawn", () =>
    provide(
      Effect.gen(function* () {
        const service = yield* CanvasService.CanvasService;
        yield* service.add(threadId, [{ symbol: "resistor_right" }]);
        const subscription = yield* service.subscribe(threadId);
        const cleared = yield* service.clear(threadId);
        expect(cleared).toEqual({ revision: 2, parts: [], wires: [] });
        const event = yield* PubSub.take(subscription);
        expect(event).toMatchObject({ type: "operations", operations: [{ type: "clear" }] });
        const again = yield* service.clear(threadId);
        expect(again).toEqual({ revision: 2, parts: [], wires: [] });
      }),
    ),
  );

  it.effect("keeps streams per thread and sends a snapshot before live operations", () =>
    provide(
      Effect.gen(function* () {
        const service = yield* CanvasService.CanvasService;
        yield* service.add(threadId, [{ symbol: "resistor_right", ref: "R1" }]);
        const first = yield* CanvasService.subscribe(service, threadId).pipe(
          Stream.take(1),
          Stream.runCollect,
        );
        expect([...first]).toMatchObject([{ type: "snapshot" }]);

        const threadSubscription = yield* service.subscribe(threadId);
        yield* service.add(threadId, [{ symbol: "capacitor_up" }]);
        expect(yield* PubSub.take(threadSubscription)).toMatchObject({
          type: "operations",
          revision: 2,
          operations: [{ type: "add", part: { ref: "C1" } }],
        });
        expect(yield* service.snapshot(otherThreadId)).toMatchObject({ revision: 0, parts: [] });
      }),
    ),
  );

  it.effect("rejects unknown symbols and duplicate refs with actionable messages", () =>
    provide(
      Effect.gen(function* () {
        const service = yield* CanvasService.CanvasService;
        const unknown = yield* service
          .add(threadId, [{ symbol: "not_a_symbol" }])
          .pipe(Effect.flip);
        expect(unknown.message).toContain("canvas_symbols");
        yield* service.add(threadId, [{ symbol: "resistor_right", ref: "R1" }]);
        const duplicate = yield* service
          .add(threadId, [{ symbol: "resistor_right", ref: "R1" }])
          .pipe(Effect.flip);
        expect(duplicate.message).toContain("R1");
      }),
    ),
  );

  it.effect("keeps explicit coordinates and round-trips a wire waypoint", () =>
    provide(
      Effect.gen(function* () {
        const service = yield* CanvasService.CanvasService;
        const added = yield* service.add(threadId, [
          { symbol: "resistor_right", ref: "R1", x: -25.4, y: 0 },
          { symbol: "capacitor_up", ref: "C1", x: 25.4, y: 0 },
          { symbol: "resistor_right", ref: "R2", x: 0, y: 12.7 },
        ]);
        expect(added.parts.map(({ ref, x, y }) => ({ ref, x, y }))).toEqual([
          { ref: "R1", x: -25.4, y: 0 },
          { ref: "C1", x: 25.4, y: 0 },
          { ref: "R2", x: 0, y: 12.7 },
        ]);
        const wired = yield* service.connect(threadId, [
          { from: "R1.2", to: "C1.1", bend: { x: 0, y: 25.4 } },
        ]);
        expect(wired.wires[0]?.bend).toEqual({ x: 0, y: 25.4 });
        const cleared = yield* service.update(threadId, {
          edits: [],
          remove: [],
          disconnect: [],
          bends: [{ from: "R1.2", to: "C1.1" }],
        });
        expect(cleared.wires[0]?.bend).toBeUndefined();
      }),
    ),
  );
});

it.effect("keeps a deliberate move when the canvas is reopened", () =>
  provide(
    Effect.gen(function* () {
      const service = yield* CanvasService.CanvasService;
      yield* service.add(threadId, [
        { symbol: "resistor_right", ref: "R1" },
        { symbol: "resistor_right", ref: "R2" },
        { symbol: "resistor_right", ref: "R3" },
        { symbol: "resistor_right", ref: "R4" },
      ]);
      const moved = yield* service.update(threadId, {
        edits: [{ ref: "R1", x: 0, y: 0 }],
        remove: [],
        disconnect: [],
      });
      expect(moved.parts.find((part) => part.ref === "R1")).toMatchObject({ x: 0, y: 0 });
      const reopened = yield* service.normalize(threadId);
      expect(reopened.revision).toBe(moved.revision);
      expect(reopened.parts.find((part) => part.ref === "R1")).toMatchObject({ x: 0, y: 0 });
    }),
  ),
);
