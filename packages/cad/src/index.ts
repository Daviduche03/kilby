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
export { encodeStl } from "./stl.ts";

export { enclosureDefaults, enclosureModel } from "./models/enclosure.ts";

export type {
  CadBounds,
  CadDiagnostic,
  CadMesh,
  CadModel,
  CadParamValue,
  CadParams,
  CadVec3,
} from "./types.ts";
