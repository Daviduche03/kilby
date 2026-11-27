export type CadParamValue = number | boolean | string;
export type CadParams = Readonly<Record<string, CadParamValue>>;

export interface CadVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CadBounds {
  readonly min: CadVec3;
  readonly max: CadVec3;
}

/** Triangle soup in millimetres: positions are xyz triples, indices are counter-clockwise. */
export interface CadMesh {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

export interface CadDiagnostic {
  readonly severity: "warning" | "error";
  readonly message: string;
}

export interface CadModel {
  readonly mesh: CadMesh;
  readonly bounds: CadBounds;
  readonly volumeMm3: number;
  readonly triangleCount: number;
  readonly diagnostics: readonly CadDiagnostic[];
}
