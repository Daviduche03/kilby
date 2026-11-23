import type {
  CanvasBend,
  CanvasConnection,
  CanvasDocument,
  CanvasOperation,
  CanvasPart,
  CanvasRotation,
  CanvasStreamEvent,
  ThreadId,
} from "@t3tools/contracts";
import {
  CANVAS_DEFAULT_BOX_MM,
  CANVAS_MAX_PARTS,
  CANVAS_MAX_WIRES,
  CANVAS_SYMBOL_SCALE,
  autoPlaceCanvasPoint,
  clampCanvasPartX,
  clampCanvasPartY,
  clampCanvasX,
  clampCanvasY,
  separateCanvasParts,
} from "@t3tools/shared/canvasModel";
import {
  boxPins,
  isKnownSymbol,
  nextDesignator,
  symbolMeta,
  symbolPins,
} from "@t3tools/shared/canvasSymbols";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SynchronizedRef from "effect/SynchronizedRef";

import { inspectCanvas, type CanvasReadModel } from "./CanvasRead.ts";
import { planCanvas, type CanvasPlan, type CanvasPlanInput } from "./CanvasPlan.ts";

export class CanvasRejectedError extends Schema.TaggedError<CanvasRejectedError>()(
  "CanvasRejectedError",
  { message: Schema.String },
) {}

export interface CanvasAddInput {
  readonly symbol?: string | undefined;
  readonly ref?: string | undefined;
  readonly value?: string | undefined;
  readonly x?: number | undefined;
  readonly y?: number | undefined;
  readonly rotation?: CanvasRotation | undefined;
  readonly sizeMm?: number | undefined;
  readonly pins?: ReadonlyArray<string> | undefined;
}

export interface CanvasUpdateInput {
  readonly edits: ReadonlyArray<{
    readonly ref: string;
    readonly x?: number | undefined;
    readonly y?: number | undefined;
    readonly rotation?: CanvasRotation | undefined;
    readonly value?: string | undefined;
    readonly sizeMm?: number | undefined;
  }>;
  readonly remove: ReadonlyArray<string>;
  readonly disconnect: ReadonlyArray<CanvasConnection>;
  /** Re-route a wire through a point, or omit `bend` to let the router choose again. */
  readonly bends?: ReadonlyArray<{
    readonly from: string;
    readonly to: string;
    readonly bend?: CanvasBend | undefined;
  }>;
}

export interface CanvasAddResult {
  readonly document: CanvasDocument;
  readonly parts: ReadonlyArray<CanvasPart>;
}

const emptyDocument = (): CanvasDocument => ({ revision: 0, parts: [], wires: [] });

const pinKeyParts = (key: string): { ref: string; pin: string } | null => {
  const dot = key.indexOf(".");
  if (dot <= 0 || dot === key.length - 1) return null;
  return { ref: key.slice(0, dot), pin: key.slice(dot + 1) };
};

const uniqueAnnotationRef = (
  symbolName: string,
  base: string,
  taken: ReadonlySet<string>,
): string => {
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base}${index}`)) index += 1;
  return `${base}${index}`;
};

const hasPin = (document: CanvasDocument, key: string): boolean => {
  const parts = pinKeyParts(key);
  if (parts === null) return false;
  const part = document.parts.find((entry) => entry.ref === parts.ref);
  return part?.pins.some((pin) => pin.name === parts.pin) === true;
};

export class CanvasService extends Context.Service<
  CanvasService,
  {
    readonly snapshot: (threadId: ThreadId) => Effect.Effect<CanvasDocument>;
    /** Parts, pins and nets as an agent reads them, without re-deriving geometry. */
    readonly inspect: (threadId: ThreadId) => Effect.Effect<CanvasReadModel>;
    /** A dry run of proposed parts and wires; it never mutates the stored document. */
    readonly plan: (threadId: ThreadId, input: CanvasPlanInput) => Effect.Effect<CanvasPlan>;
    readonly subscribe: (
      threadId: ThreadId,
    ) => Effect.Effect<PubSub.Subscription<CanvasStreamEvent>, never, Scope.Scope>;
    readonly add: (
      threadId: ThreadId,
      inputs: ReadonlyArray<CanvasAddInput>,
    ) => Effect.Effect<CanvasAddResult, CanvasRejectedError>;
    readonly connect: (
      threadId: ThreadId,
      connections: ReadonlyArray<CanvasConnection>,
    ) => Effect.Effect<CanvasDocument, CanvasRejectedError>;
    readonly update: (
      threadId: ThreadId,
      input: CanvasUpdateInput,
    ) => Effect.Effect<CanvasDocument, CanvasRejectedError>;
    readonly clear: (threadId: ThreadId) => Effect.Effect<CanvasDocument>;
    /** Repairs a design drawn before placement cleanup existed; a no-op when it is already clean. */
    readonly normalize: (threadId: ThreadId) => Effect.Effect<CanvasDocument>;
  }
>()("t3/canvas/CanvasService") {}

const make = Effect.gen(function* CanvasServiceMake() {
  const documents = yield* SynchronizedRef.make<ReadonlyMap<ThreadId, CanvasDocument>>(new Map());
  const normalizedRevisions = yield* SynchronizedRef.make<ReadonlyMap<ThreadId, number>>(new Map());
  const channels = yield* SynchronizedRef.make<
    ReadonlyMap<ThreadId, PubSub.PubSub<CanvasStreamEvent>>
  >(new Map());

  const channelFor = Effect.fn("CanvasService.channelFor")(function* (threadId: ThreadId) {
    return yield* SynchronizedRef.modifyEffect(channels, (current) => {
      const existing = current.get(threadId);
      if (existing !== undefined) return Effect.succeed([existing, current] as const);
      return PubSub.unbounded<CanvasStreamEvent>().pipe(
        Effect.map((created) => [created, new Map(current).set(threadId, created)] as const),
      );
    });
  });

  const publish = Effect.fn("CanvasService.publish")(function* (
    threadId: ThreadId,
    event: CanvasStreamEvent,
  ) {
    const channel = yield* channelFor(threadId);
    yield* PubSub.publish(channel, event);
  });

  const markNormalized = (threadId: ThreadId, revision: number) =>
    SynchronizedRef.update(normalizedRevisions, (current) =>
      new Map(current).set(threadId, revision),
    );

  const readDocument = (threadId: ThreadId) =>
    SynchronizedRef.get(documents).pipe(
      Effect.map((current) => current.get(threadId) ?? emptyDocument()),
    );

  const snapshot = Effect.fn("CanvasService.snapshot")(function* (threadId: ThreadId) {
    return yield* readDocument(threadId);
  });

  const inspect = Effect.fn("CanvasService.inspect")(function* (threadId: ThreadId) {
    return inspectCanvas(yield* readDocument(threadId));
  });

  const plan = Effect.fn("CanvasService.plan")(function* (
    threadId: ThreadId,
    input: CanvasPlanInput,
  ) {
    return planCanvas(yield* readDocument(threadId), input);
  });

  const subscribe = Effect.fn("CanvasService.subscribe")(function* (threadId: ThreadId) {
    const channel = yield* channelFor(threadId);
    return yield* PubSub.subscribe(channel);
  });

  const add = Effect.fn("CanvasService.add")(function* (
    threadId: ThreadId,
    inputs: ReadonlyArray<CanvasAddInput>,
  ) {
    if (inputs.length === 0) return { document: yield* readDocument(threadId), parts: [] };

    const outcome = yield* SynchronizedRef.modifyEffect(documents, (current) => {
      const document = current.get(threadId) ?? emptyDocument();
      const taken = new Set(document.parts.map((part) => part.ref));
      const added: CanvasPart[] = [];
      const operations: CanvasOperation[] = [];
      // Explicit coordinates are the caller's design; the layout pass must not move them.
      const pinned = new Set<string>();

      for (const input of inputs) {
        if (document.parts.length + added.length >= CANVAS_MAX_PARTS) {
          return Effect.fail(
            new CanvasRejectedError({
              message: `The Canvas already has ${CANVAS_MAX_PARTS} parts. Remove some before adding more.`,
            }),
          );
        }
        const symbol = input.symbol?.trim() ?? "";
        if (symbol !== "" && !isKnownSymbol(symbol)) {
          return Effect.fail(
            new CanvasRejectedError({
              message: `Unknown symbol ${symbol}. Search the library with canvas_symbols, or pass pins to draw a generic IC box.`,
            }),
          );
        }
        const meta = symbolMeta(symbol);
        const ref =
          input.ref?.trim() ||
          (meta.isAnnotation
            ? uniqueAnnotationRef(symbol, meta.prefix, taken)
            : nextDesignator(symbol, taken));
        if (taken.has(ref)) {
          return Effect.fail(
            new CanvasRejectedError({
              message: `A part named ${ref} is already on the Canvas. Use a different ref, or canvas_update it instead.`,
            }),
          );
        }
        taken.add(ref);

        const explicit = input.x !== undefined && input.y !== undefined;
        if (explicit) pinned.add(ref);
        const position = explicit
          ? { x: clampCanvasX(input.x!), y: clampCanvasY(input.y!) }
          : autoPlaceCanvasPoint(document.parts.length + added.length);
        const pins =
          symbol === ""
            ? boxPins(
                input.pins ?? ["1", "2"],
                (input.sizeMm ?? CANVAS_DEFAULT_BOX_MM) * CANVAS_SYMBOL_SCALE,
              )
            : symbolPins(symbol);
        const part: CanvasPart = {
          ref,
          value: input.value ?? meta.value,
          symbol,
          x: position.x,
          y: position.y,
          ...(input.rotation === undefined ? {} : { rotation: input.rotation }),
          ...(input.sizeMm === undefined ? {} : { sizeMm: input.sizeMm }),
          pins,
        };
        added.push(part);
      }

      // Placing a whole circuit in one call usually means several boxes touch. Give every new
      // part clearance now; existing parts stay where the user or an earlier turn put them.
      const movable = new Set(added.map((part) => part.ref));
      const laidOut = separateCanvasParts([...document.parts, ...added], {
        movable,
        pinned,
        spread: false,
      });
      const finalByRef = new Map(laidOut.map((part) => [part.ref, part]));
      const finalAdded = added.map((part) => finalByRef.get(part.ref) ?? part);
      for (const part of finalAdded) operations.push({ type: "add", part });

      const next: CanvasDocument = {
        revision: document.revision + 1,
        parts: laidOut,
        wires: document.wires,
      };
      return Effect.succeed([
        { document: next, parts: finalAdded, operations },
        new Map(current).set(threadId, next),
      ] as const);
    });

    yield* publish(threadId, {
      type: "operations",
      revision: outcome.document.revision,
      operations: outcome.operations,
    });
    yield* markNormalized(threadId, outcome.document.revision);
    return { document: outcome.document, parts: outcome.parts };
  });

  const connect = Effect.fn("CanvasService.connect")(function* (
    threadId: ThreadId,
    connections: ReadonlyArray<CanvasConnection>,
  ) {
    const outcome = yield* SynchronizedRef.modifyEffect(documents, (current) => {
      const document = current.get(threadId) ?? emptyDocument();
      const operations: CanvasOperation[] = [];
      const wires = [...document.wires];
      for (const connection of connections) {
        const from = connection.from.trim();
        const to = connection.to.trim();
        if (!hasPin(document, from) || !hasPin(document, to)) {
          const missing = !hasPin(document, from) ? from : to;
          return Effect.fail(
            new CanvasRejectedError({
              message: `No pin named ${missing} on the Canvas. Use canvas_read to see the pins of each part.`,
            }),
          );
        }
        if (from === to) continue;
        const bend =
          connection.bend === undefined
            ? undefined
            : { x: clampCanvasX(connection.bend.x), y: clampCanvasY(connection.bend.y) };
        const existing = wires.findIndex(
          (wire) =>
            (wire.from === from && wire.to === to) || (wire.from === to && wire.to === from),
        );
        if (existing !== -1) {
          // Re-sending a wire with a bend re-routes it; without one it stays exactly as drawn.
          const wire = wires[existing]!;
          if (bend === undefined) continue;
          if (wire.bend?.x === bend.x && wire.bend?.y === bend.y) continue;
          wires[existing] = { ...wire, bend };
          operations.push({ type: "connect", from: wire.from, to: wire.to, bend });
          continue;
        }
        if (wires.length >= CANVAS_MAX_WIRES) {
          return Effect.fail(
            new CanvasRejectedError({
              message: `The Canvas already has ${CANVAS_MAX_WIRES} wires. Remove some before adding more.`,
            }),
          );
        }
        wires.push({ from, to, ...(bend === undefined ? {} : { bend }) });
        operations.push({ type: "connect", from, to, ...(bend === undefined ? {} : { bend }) });
      }
      if (operations.length === 0) {
        return Effect.succeed([undefined, current] as const);
      }
      const next: CanvasDocument = {
        revision: document.revision + 1,
        parts: document.parts,
        wires,
      };
      return Effect.succeed([
        { document: next, operations },
        new Map(current).set(threadId, next),
      ] as const);
    });
    if (outcome === undefined) return yield* readDocument(threadId);
    yield* publish(threadId, {
      type: "operations",
      revision: outcome.document.revision,
      operations: outcome.operations,
    });
    yield* markNormalized(threadId, outcome.document.revision);
    return outcome.document;
  });

  const update = Effect.fn("CanvasService.update")(function* (
    threadId: ThreadId,
    input: CanvasUpdateInput,
  ) {
    const outcome = yield* SynchronizedRef.modifyEffect(documents, (current) => {
      const document = current.get(threadId) ?? emptyDocument();
      const operations: CanvasOperation[] = [];
      let parts = document.parts;
      let wires = document.wires;

      for (const edit of input.edits) {
        const part = parts.find((entry) => entry.ref === edit.ref);
        if (part === undefined) {
          return Effect.fail(
            new CanvasRejectedError({
              message: `No part named ${edit.ref} on the Canvas. Use canvas_read to see the parts.`,
            }),
          );
        }
        const patch: {
          x?: number;
          y?: number;
          rotation?: CanvasRotation;
          value?: string;
          sizeMm?: number;
        } = {};
        const sizeMm =
          edit.sizeMm === undefined ? part.sizeMm : Math.max(2, Math.min(48, edit.sizeMm));
        if (sizeMm !== part.sizeMm && sizeMm !== undefined) patch.sizeMm = sizeMm;
        // A resize moves the box edges, so re-clamp the centre against the new size too.
        if (edit.x !== undefined || edit.y !== undefined || patch.sizeMm !== undefined) {
          const sized = {
            ...part,
            ...(patch.sizeMm === undefined ? {} : { sizeMm: patch.sizeMm }),
          };
          const x = clampCanvasPartX(sized, edit.x ?? part.x);
          const y = clampCanvasPartY(sized, edit.y ?? part.y);
          if (x !== part.x) patch.x = x;
          if (y !== part.y) patch.y = y;
          // A move is applied as a point, so carry both axes whenever one changed.
          if (patch.x !== undefined || patch.y !== undefined) {
            patch.x = x;
            patch.y = y;
          }
        }
        if (edit.rotation !== undefined && edit.rotation !== part.rotation) {
          patch.rotation = edit.rotation;
        }
        if (edit.value !== undefined && edit.value !== part.value) patch.value = edit.value;
        if (Object.keys(patch).length === 0) continue;
        // A resized box spreads its pins to match; the client derives the same pins locally.
        const pins =
          patch.sizeMm !== undefined && part.symbol === ""
            ? boxPins(
                part.pins.map((pin) => pin.name),
                patch.sizeMm * CANVAS_SYMBOL_SCALE,
              )
            : undefined;
        parts = parts.map((entry) =>
          entry.ref === edit.ref
            ? { ...entry, ...patch, ...(pins === undefined ? {} : { pins }) }
            : entry,
        );
        operations.push({ type: "update", ref: edit.ref, ...patch });
      }

      for (const disconnect of input.disconnect) {
        const from = disconnect.from.trim();
        const to = disconnect.to.trim();
        const exists = wires.some(
          (wire) =>
            (wire.from === from && wire.to === to) || (wire.from === to && wire.to === from),
        );
        if (!exists) continue;
        wires = wires.filter(
          (wire) =>
            !((wire.from === from && wire.to === to) || (wire.from === to && wire.to === from)),
        );
        operations.push({ type: "disconnect", from, to });
      }

      for (const entry of input.bends ?? []) {
        const from = entry.from.trim();
        const to = entry.to.trim();
        const index = wires.findIndex(
          (wire) =>
            (wire.from === from && wire.to === to) || (wire.from === to && wire.to === from),
        );
        if (index === -1) continue;
        const wire = wires[index]!;
        const bend =
          entry.bend === undefined
            ? undefined
            : { x: clampCanvasX(entry.bend.x), y: clampCanvasY(entry.bend.y) };
        if (wire.bend?.x === bend?.x && wire.bend?.y === bend?.y) continue;
        wires = wires.map((candidate, position) =>
          position === index
            ? bend === undefined
              ? { from: candidate.from, to: candidate.to }
              : { ...candidate, bend }
            : candidate,
        );
        operations.push({
          type: "connect",
          from: wire.from,
          to: wire.to,
          ...(bend === undefined ? {} : { bend }),
        });
      }

      for (const ref of input.remove) {
        const trimmed = ref.trim();
        const part = parts.find((entry) => entry.ref === trimmed);
        if (part === undefined) {
          return Effect.fail(
            new CanvasRejectedError({
              message: `No part named ${trimmed} on the Canvas. Use canvas_read to see the parts.`,
            }),
          );
        }
        parts = parts.filter((entry) => entry.ref !== trimmed);
        wires = wires.filter((wire) => {
          const from = pinKeyParts(wire.from);
          const to = pinKeyParts(wire.to);
          return from?.ref !== trimmed && to?.ref !== trimmed;
        });
        operations.push({ type: "remove", ref: trimmed });
      }

      if (operations.length === 0) return Effect.succeed([undefined, current] as const);
      const next: CanvasDocument = {
        revision: document.revision + 1,
        parts,
        wires,
      };
      return Effect.succeed([
        { document: next, operations },
        new Map(current).set(threadId, next),
      ] as const);
    });
    if (outcome === undefined) return yield* readDocument(threadId);
    yield* publish(threadId, {
      type: "operations",
      revision: outcome.document.revision,
      operations: outcome.operations,
    });
    yield* markNormalized(threadId, outcome.document.revision);
    return outcome.document;
  });

  const clear = Effect.fn("CanvasService.clear")(function* (threadId: ThreadId) {
    const outcome = yield* SynchronizedRef.modifyEffect(documents, (current) => {
      const document = current.get(threadId) ?? emptyDocument();
      if (document.parts.length === 0 && document.wires.length === 0) {
        return Effect.succeed([undefined, current] as const);
      }
      const next: CanvasDocument = { revision: document.revision + 1, parts: [], wires: [] };
      return Effect.succeed([next, new Map(current).set(threadId, next)] as const);
    });
    if (outcome === undefined) return yield* readDocument(threadId);
    yield* publish(threadId, {
      type: "operations",
      revision: outcome.revision,
      operations: [{ type: "clear" }],
    });
    yield* markNormalized(threadId, outcome.revision);
    return outcome;
  });

  const normalize = Effect.fn("CanvasService.normalize")(function* (threadId: ThreadId) {
    const currentDocument = yield* readDocument(threadId);
    const normalizedRevision = (yield* SynchronizedRef.get(normalizedRevisions)).get(threadId);
    if (normalizedRevision === currentDocument.revision) return currentDocument;

    const outcome = yield* SynchronizedRef.modifyEffect(documents, (current) => {
      const document = current.get(threadId) ?? emptyDocument();
      if (document.parts.length < 2) return Effect.succeed([undefined, current] as const);
      const laidOut = separateCanvasParts(document.parts);
      const byRef = new Map(laidOut.map((part) => [part.ref, part]));
      const operations: CanvasOperation[] = [];
      for (const part of document.parts) {
        const next = byRef.get(part.ref);
        if (next === undefined || (next.x === part.x && next.y === part.y)) continue;
        operations.push({ type: "update", ref: part.ref, x: next.x, y: next.y });
      }
      if (operations.length === 0) return Effect.succeed([undefined, current] as const);
      const next: CanvasDocument = {
        revision: document.revision + 1,
        parts: laidOut,
        wires: document.wires,
      };
      return Effect.succeed([
        { document: next, operations },
        new Map(current).set(threadId, next),
      ] as const);
    });
    if (outcome === undefined) {
      yield* markNormalized(threadId, currentDocument.revision);
      return yield* readDocument(threadId);
    }
    yield* publish(threadId, {
      type: "operations",
      revision: outcome.document.revision,
      operations: outcome.operations,
    });
    yield* markNormalized(threadId, outcome.document.revision);
    return outcome.document;
  });

  return CanvasService.of({
    snapshot,
    subscribe,
    add,
    connect,
    update,
    clear,
    normalize,
    inspect,
    plan,
  });
});

export const layer = Layer.effect(CanvasService, make);

export const subscribe = (service: CanvasService["Service"], threadId: ThreadId) =>
  Stream.unwrap(
    Effect.gen(function* () {
      // Older designs may predate placement cleanup; fix their spacing before the first frame.
      const document = yield* service.normalize(threadId);
      // Subscribe after normalization but before reading nothing else, so a change arriving now
      // still reaches this subscription.
      const subscription = yield* service.subscribe(threadId);
      const initial: CanvasStreamEvent = { type: "snapshot", document };
      return Stream.concat(Stream.make(initial), Stream.fromSubscription(subscription));
    }),
  ).pipe(Stream.scoped);
