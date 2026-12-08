import * as Schema from "effect/Schema";

import { NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

/** A schematic pin, positioned in millimetres relative to its part's centre, +Y up. */
export const CanvasPin = Schema.Struct({
  name: TrimmedNonEmptyString,
  number: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  x: Schema.Number,
  y: Schema.Number,
  facing: Schema.Literals(["left", "right", "up", "down"]),
});
export type CanvasPin = typeof CanvasPin.Type;

export const CanvasRotation = Schema.Literals([0, 90, 180, 270]);
export type CanvasRotation = typeof CanvasRotation.Type;

/** One placed part. `symbol` is a `schematic-symbols` name, or empty for a generic IC box. */
export const CanvasPart = Schema.Struct({
  ref: TrimmedNonEmptyString,
  value: Schema.String,
  symbol: Schema.String,
  x: Schema.Number,
  y: Schema.Number,
  rotation: Schema.optional(CanvasRotation),
  /** Per-part drawn size in millimetres; falls back to the symbol family default. */
  sizeMm: Schema.optional(Schema.Number.check(Schema.isGreaterThan(0))),
  /** Net-label parts converted from circuit JSON: the rail symbol alone cannot say the net kind. */
  isGround: Schema.optional(Schema.Boolean),
  isPower: Schema.optional(Schema.Boolean),
  pins: Schema.Array(CanvasPin),
});
export type CanvasPart = typeof CanvasPart.Type;

/** A routing waypoint in millimetres on the sheet, +Y up. */
export const CanvasBend = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
});
export type CanvasBend = typeof CanvasBend.Type;

/** A wire between two pins, each written `REF.PIN`, for example `U1.SW` or `R1.2`. */
export const CanvasConnection = Schema.Struct({
  from: TrimmedNonEmptyString,
  to: TrimmedNonEmptyString,
  /**
   * Routes this wire through this point instead of letting the router choose. The router still
   * runs when the net is reduced to a spanning tree, so a bend only applies to the wire it names.
   */
  bend: Schema.optional(CanvasBend),
});
export type CanvasConnection = typeof CanvasConnection.Type;

export const CanvasDocument = Schema.Struct({
  revision: NonNegativeInt,
  parts: Schema.Array(CanvasPart),
  wires: Schema.Array(CanvasConnection),
});
export type CanvasDocument = typeof CanvasDocument.Type;

/**
 * The edits an agent made in one tool call. A part's `add` already carries its assigned ref,
 * position and pins, so replaying the operations reproduces the document exactly.
 */
export const CanvasOperation = Schema.Union([
  Schema.Struct({ type: Schema.Literal("add"), part: CanvasPart }),
  Schema.Struct({
    type: Schema.Literal("update"),
    ref: TrimmedNonEmptyString,
    x: Schema.optional(Schema.Number),
    y: Schema.optional(Schema.Number),
    rotation: Schema.optional(CanvasRotation),
    value: Schema.optional(Schema.String),
    sizeMm: Schema.optional(Schema.Number),
  }),
  Schema.Struct({
    type: Schema.Literal("connect"),
    from: TrimmedNonEmptyString,
    to: TrimmedNonEmptyString,
    bend: Schema.optional(CanvasBend),
  }),
  Schema.Struct({
    type: Schema.Literal("disconnect"),
    from: TrimmedNonEmptyString,
    to: TrimmedNonEmptyString,
  }),
  Schema.Struct({ type: Schema.Literal("remove"), ref: TrimmedNonEmptyString }),
  Schema.Struct({ type: Schema.Literal("clear") }),
]);
export type CanvasOperation = typeof CanvasOperation.Type;

export const CanvasStreamEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("snapshot"),
    document: CanvasDocument,
  }),
  Schema.Struct({
    type: Schema.Literal("operations"),
    revision: NonNegativeInt,
    operations: Schema.Array(CanvasOperation),
  }),
]);
export type CanvasStreamEvent = typeof CanvasStreamEvent.Type;
