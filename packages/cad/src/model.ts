import { prepareCad } from "./occt.ts";
import { createCad } from "./runtime.ts";

export {
  CadModelError,
  loadModel,
  resolveParams,
  type CadModelContext,
  type CadModelModule,
  type CadModelPhase,
} from "./runtime.ts";

const cad = createCad(prepareCad);

export const buildShapes = cad.buildShapes;
export const runModel = cad.render;
export const exportStep = cad.exportStep;
