import { Schema } from "effect";
import { measureVolume, type Shape3D } from "replicad";

import type { CadBounds, CadDiagnostic, CadModel, CadParamValue, CadParams } from "./types.ts";

/** What an agent-authored model module must export. */
export interface CadModelModule {
  /** Parameter values the model accepts, with the value to use when one is not supplied. */
  readonly defaults?: CadParams;
  readonly main: (context: CadModelContext) => Shape3D | readonly Shape3D[];
}

export interface CadModelContext {
  /** The configured OpenCascade helpers, so a model never imports the kernel itself. */
  readonly replicad: typeof import("replicad");
  readonly params: CadParams;
}

export type CadModelPhase = "load" | "params" | "build" | "mesh" | "timeout";

export class CadModelError extends Schema.TaggedError<CadModelError>()("CadModelError", {
  phase: Schema.Literals(["load", "params", "build", "mesh", "timeout"]),
  message: Schema.String,
}) {}

const MESH_TOLERANCE = 0.05;
const ANGULAR_TOLERANCE = 0.15;

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** `export const x` / `export function f` become plain declarations. */
const EXPORT_DECLARATION =
  /^[ \t]*export[ \t]+(?=(?:const|let|var|function|class|async[ \t]+function)\b)/gm;
/** `export { a, b };` has nothing to re-export, so it is dropped. */
const EXPORT_LIST = /^[ \t]*export[ \t]*\{[^}]*\}[ \t]*;?[ \t]*$/gm;

/**
 * Evaluated as a function body, not a module: the desktop CSP has no `data:` in `script-src`, so a
 * `data:` URL import fails before the model runs. Only `defaults` and `main` are read back.
 */
export async function loadModel(source: string): Promise<CadModelModule> {
  const body = source.replace(EXPORT_LIST, "").replace(EXPORT_DECLARATION, "");
  const tail =
    ';return { defaults: typeof defaults === "undefined" ? undefined : defaults,' +
    ' main: typeof main === "undefined" ? undefined : main };';

  let loaded: { readonly defaults?: unknown; readonly main?: unknown };
  try {
    const factory = new Function(`${body}\n${tail}`) as () => {
      readonly defaults?: unknown;
      readonly main?: unknown;
    };
    loaded = factory();
  } catch (error) {
    throw new CadModelError({
      phase: "load",
      message: `Model failed to load: ${describe(error)}`,
    });
  }

  if (typeof loaded.main !== "function") {
    throw new CadModelError({ phase: "load", message: "Model must export a `main` function." });
  }
  if (
    loaded.defaults !== undefined &&
    (loaded.defaults === null || typeof loaded.defaults !== "object")
  ) {
    throw new CadModelError({
      phase: "load",
      message: "Model `defaults` must be an object when present.",
    });
  }
  return loaded as CadModelModule;
}

function sameKind(value: CadParamValue, fallback: CadParamValue): boolean {
  return typeof value === typeof fallback;
}

/**
 * Unknown keys are an error rather than a silent no-op: an agent that misspells `wallThickness`
 * would otherwise ship the default and never learn why its change did nothing.
 */
export function resolveParams(defaults: CadParams | undefined, overrides: CadParams): CadParams {
  const base = defaults ?? {};
  const unknown = Object.keys(overrides).filter((key) => !(key in base));
  if (unknown.length > 0) {
    throw new CadModelError({
      phase: "params",
      message:
        `Unknown parameter${unknown.length === 1 ? "" : "s"}: ${unknown.join(", ")}. ` +
        `This model accepts ${Object.keys(base).join(", ") || "none"}.`,
    });
  }

  const params: Record<string, CadParamValue> = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    const fallback = base[key];
    if (fallback === undefined) continue;
    if (!sameKind(value, fallback)) {
      throw new CadModelError({
        phase: "params",
        message: `Parameter "${key}" expects a ${typeof fallback}, received a ${typeof value}.`,
      });
    }
    if (typeof value === "number" && !Number.isFinite(value)) {
      throw new CadModelError({
        phase: "params",
        message: `Parameter "${key}" must be a finite number.`,
      });
    }
    params[key] = value;
  }

  return params;
}

function boundsOf(shapes: readonly Shape3D[]): CadBounds {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  for (const shape of shapes) {
    const [[x0, y0, z0], [x1, y1, z1]] = shape.boundingBox.bounds;
    minX = Math.min(minX, x0);
    minY = Math.min(minY, y0);
    minZ = Math.min(minZ, z0);
    maxX = Math.max(maxX, x1);
    maxY = Math.max(maxY, y1);
    maxZ = Math.max(maxZ, z1);
  }

  return {
    min: { x: minX, y: minY, z: minZ },
    max: { x: maxX, y: maxY, z: maxZ },
  };
}

/** Fusion-free merge: each solid keeps its indices, offset into one buffer. */
function mergeMeshes(shapes: readonly Shape3D[]): {
  positions: Float32Array;
  indices: Uint32Array;
} {
  const positions: number[] = [];
  const indices: number[] = [];

  for (const shape of shapes) {
    const mesh = shape.mesh({ tolerance: MESH_TOLERANCE, angularTolerance: ANGULAR_TOLERANCE });
    const offset = positions.length / 3;
    for (const value of mesh.vertices) positions.push(value);
    for (const index of mesh.triangles) indices.push(index + offset);
  }

  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

/**
 * Builds the model's solids. Split from meshing because STEP export needs the B-rep, while the
 * viewer only ever needs the mesh, and both must come from the same build.
 */
async function buildShapesWith(
  prepare: () => Promise<void>,
  source: string | CadModelModule,
  overrides: CadParams,
): Promise<readonly Shape3D[]> {
  await prepare();
  const model = typeof source === "string" ? await loadModel(source) : source;
  const params = resolveParams(model.defaults, overrides);

  let built: unknown;
  try {
    const replicad = await import("replicad");
    built = await model.main({ replicad, params });
  } catch (error) {
    throw new CadModelError({
      phase: "build",
      message: `Model failed to build: ${describe(error)}`,
    });
  }

  const shapes = (Array.isArray(built) ? built : [built]) as Shape3D[];
  if (shapes.length === 0) {
    throw new CadModelError({ phase: "build", message: "Model returned no shapes." });
  }
  for (const shape of shapes) {
    if (shape === null || typeof shape !== "object" || typeof shape.mesh !== "function") {
      throw new CadModelError({
        phase: "build",
        message: "Model must return a solid (or an array of solids); it returned something else.",
      });
    }
  }
  return shapes;
}

/**
 * Builds one model and hands back the geometry the rest of the app needs. Everything that can go
 * wrong is reported with the phase it happened in, because "fillet failed" and "your JS throws"
 * need very different fixes from whoever asked.
 */
async function runModelWith(
  prepare: () => Promise<void>,
  source: string | CadModelModule,
  overrides: CadParams,
): Promise<CadModel> {
  const shapes = await buildShapesWith(prepare, source, overrides);

  let mesh: { positions: Float32Array; indices: Uint32Array };
  try {
    mesh = mergeMeshes(shapes);
  } catch (error) {
    throw new CadModelError({
      phase: "mesh",
      message: `Model could not be meshed: ${describe(error)}`,
    });
  }

  const triangleCount = mesh.indices.length / 3;
  const diagnostics: CadDiagnostic[] =
    triangleCount === 0
      ? [{ severity: "error", message: "The model produced no triangles; check its geometry." }]
      : [];

  return {
    mesh,
    bounds: boundsOf(shapes),
    volumeMm3: shapes.reduce((total, shape) => total + measureVolume(shape), 0),
    triangleCount,
    diagnostics,
  };
}

/**
 * STEP is the reason this package exists rather than a mesh library: it carries exact surfaces and
 * units, which is what a fabricator or another CAD tool needs. It is only produced on request.
 */
async function exportStepWith(
  prepare: () => Promise<void>,
  source: string | CadModelModule,
  overrides: CadParams,
): Promise<ArrayBuffer> {
  const shapes = await buildShapesWith(prepare, source, overrides);
  const { exportSTEP } = await import("replicad");
  const blob = exportSTEP(shapes.map((shape) => ({ shape })));
  return blob.arrayBuffer();
}

export interface CadRuntime {
  /** Solids, for STEP export; the viewer never needs them. */
  buildShapes(source: string | CadModelModule, overrides?: CadParams): Promise<readonly Shape3D[]>;
  render(source: string | CadModelModule, overrides?: CadParams): Promise<CadModel>;
  exportStep(source: string | CadModelModule, overrides?: CadParams): Promise<ArrayBuffer>;
}

/**
 * The same model logic behind either kernel boot: Node resolves the wasm off the filesystem, the
 * browser fetches it, and neither changes what a model is or how it fails.
 */
export function createCad(prepare: () => Promise<void>): CadRuntime {
  return {
    buildShapes: (source, overrides = {}) => buildShapesWith(prepare, source, overrides),
    render: (source, overrides = {}) => runModelWith(prepare, source, overrides),
    exportStep: (source, overrides = {}) => exportStepWith(prepare, source, overrides),
  };
}
