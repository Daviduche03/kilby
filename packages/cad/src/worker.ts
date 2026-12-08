import { exportStep, runModel } from "./model.ts";
import { encodeStl } from "./stl.ts";
import type { CadBounds, CadDiagnostic, CadParams } from "./types.ts";

/** One unit of work for the CAD worker. Jobs are plain data so they cross a thread boundary. */
export type CadJob =
  | { readonly kind: "render"; readonly source: string; readonly params: CadParams }
  | {
      readonly kind: "export";
      readonly format: "stl" | "step";
      readonly source: string;
      readonly params: CadParams;
      readonly name: string;
    };

export interface CadRenderOutcome {
  readonly kind: "render";
  readonly positions: ArrayBuffer;
  readonly indices: ArrayBuffer;
  readonly bounds: CadBounds;
  readonly volumeMm3: number;
  readonly triangleCount: number;
  readonly diagnostics: readonly CadDiagnostic[];
}

export interface CadExportOutcome {
  readonly kind: "export";
  readonly format: "stl" | "step";
  readonly bytes: ArrayBuffer;
  readonly fileName: string;
}

export type CadOutcome = CadRenderOutcome | CadExportOutcome;

/**
 * Runs one job inside the worker. Buffers are returned rather than typed arrays so the caller can
 * transfer them without copying.
 */
export async function runJob(job: CadJob): Promise<CadOutcome> {
  if (job.kind === "render") {
    const model = await runModel(job.source, job.params);
    return {
      kind: "render",
      positions: model.mesh.positions.buffer as ArrayBuffer,
      indices: model.mesh.indices.buffer as ArrayBuffer,
      bounds: model.bounds,
      volumeMm3: model.volumeMm3,
      triangleCount: model.triangleCount,
      diagnostics: model.diagnostics,
    };
  }

  const fileName = `${job.name}.${job.format}`;
  const bytes =
    job.format === "stl"
      ? encodeStl((await runModel(job.source, job.params)).mesh, job.name)
      : await exportStep(job.source, job.params);
  return { kind: "export", format: job.format, bytes, fileName };
}
