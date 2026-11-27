import { Schema } from "effect";

/**
 * CAD crosses a process boundary: a worker builds the geometry and the client only ever renders it.
 * These are the schemas for that hop. Meshes travel as raw little-endian buffers rather than JSON
 * arrays, because a case is tens of thousands of triangles and a number per coordinate would cost
 * megabytes for nothing.
 */

export const CadParamValue = Schema.Union([Schema.Number, Schema.Boolean, Schema.String]);
export type CadParamValue = typeof CadParamValue.Type;

export const CadParams = Schema.Record(Schema.String, CadParamValue);
export type CadParams = typeof CadParams.Type;

export const CadVec3 = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  z: Schema.Number,
});
export type CadVec3 = typeof CadVec3.Type;

export const CadBounds = Schema.Struct({ min: CadVec3, max: CadVec3 });
export type CadBounds = typeof CadBounds.Type;

export const CadDiagnostic = Schema.Struct({
  severity: Schema.Literals(["warning", "error"]),
  message: Schema.String,
});
export type CadDiagnostic = typeof CadDiagnostic.Type;

export const CadModelFormat = Schema.Literals(["stl", "step"]);
export type CadModelFormat = typeof CadModelFormat.Type;

export const CadRenderRequest = Schema.Struct({
  /** The model module's source text. This is the artefact that gets reviewed and versioned. */
  source: Schema.String,
  params: CadParams,
});
export type CadRenderRequest = typeof CadRenderRequest.Type;

export const CadExportRequest = Schema.Struct({
  source: Schema.String,
  params: CadParams,
  format: CadModelFormat,
});
export type CadExportRequest = typeof CadExportRequest.Type;

/**
 * `positions` is float32 xyz triples, `indices` is uint32 triangle corners, both little-endian.
 * Keeping the budget here rather than in the UI: a preview above this many triangles is a wire
 * problem before it is a rendering problem.
 */
export const CAD_PREVIEW_TRIANGLE_BUDGET = 60_000;

export const CadMeshPayload = Schema.Struct({
  positions: Schema.Uint8Array,
  indices: Schema.Uint8Array,
  bounds: CadBounds,
  volumeMm3: Schema.Number,
  triangleCount: Schema.Number,
  diagnostics: Schema.Array(CadDiagnostic),
});
export type CadMeshPayload = typeof CadMeshPayload.Type;

export interface CadMeshArrays {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

/**
 * Views the payload's buffers without copying. Throws when the byte lengths disagree with the
 * triangle count, which is the one thing a naive sender gets wrong and the symptom is a blank
 * viewport rather than an error.
 */
export function decodeCadMesh(payload: CadMeshPayload): CadMeshArrays {
  const { positions, indices } = payload;
  if (positions.byteLength % 12 !== 0) {
    throw new Error("CAD positions must be float32 xyz triples.");
  }
  if (indices.byteLength % 12 !== 0) {
    throw new Error("CAD indices must be uint32 triangles.");
  }
  if (indices.byteLength / 12 !== payload.triangleCount) {
    throw new Error(
      `CAD mesh says ${payload.triangleCount} triangles but carries ${indices.byteLength / 12}.`,
    );
  }
  return {
    positions: new Float32Array(positions.buffer, positions.byteOffset, positions.byteLength / 4),
    indices: new Uint32Array(indices.buffer, indices.byteOffset, indices.byteLength / 4),
  };
}
