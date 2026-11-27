export {
  CadModelError,
  buildShapes,
  exportStep,
  loadModel,
  resolveParams,
  runModel,
} from "./model.ts";
export type { CadModelContext, CadModelModule, CadModelPhase } from "./model.ts";

export { prepareCad } from "./occt.ts";
export { createCad } from "./runtime.ts";
export type { CadRuntime } from "./runtime.ts";
export { createCadRunner } from "./runner.ts";
export { encodeStl } from "./stl.ts";

export { enclosureDefaults, enclosureModel } from "./models/enclosure.ts";

export type {
  CadBounds,
  CadDiagnostic,
  CadExportFile,
  CadMesh,
  CadModel,
  CadParamValue,
  CadParams,
  CadRunner,
  CadRunnerOptions,
  CadVec3,
} from "./types.ts";
