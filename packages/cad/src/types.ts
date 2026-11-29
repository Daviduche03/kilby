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

export interface CadExportFile {
  readonly bytes: Uint8Array;
  readonly fileName: string;
}

export interface CadRunner {
  render(source: string, params?: CadParams): Promise<CadModel>;
  exportFile(
    source: string,
    params: CadParams,
    format: "stl" | "step",
    name?: string,
  ): Promise<CadExportFile>;
  /** Cache counters, so a caller can tell whether a render cost anything. */
  readonly stats: { readonly hits: number; readonly misses: number };
  dispose(): Promise<void>;
}

export interface CadRunnerOptions {
  /**
   * URL of the module the worker imports. The host supplies this because only it knows how its
   * build resolved the module: a bundled server points at an emitted sibling, source points at TS.
   */
  readonly workerEntry?: string;
  /** A model that runs longer than this is killed rather than allowed to hold the thread. */
  readonly timeoutMs?: number;
  /** Meshes and exported files are held here until it fills; then the oldest go first. */
  readonly cacheBytes?: number;
}
