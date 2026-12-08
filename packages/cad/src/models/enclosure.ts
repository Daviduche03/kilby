import type { CadModelContext, CadModelModule } from "../model.ts";
import type { CadParams } from "../types.ts";

/**
 * The reference model: an open-top case around a board, with a real fillet on the vertical edges
 * and an optional port through one wall. It exists to prove the model contract end to end, and to
 * give the Case tab and the agent the same code once the tab reads models instead of hardcoding.
 */
export const enclosureDefaults: CadParams = {
  boardWidth: 60,
  boardHeight: 40,
  boardThickness: 1.6,
  wall: 2,
  clearance: 1,
  floor: 2,
  height: 14,
  fillet: 2,
  portDiameter: 0,
};

function read(params: CadParams, key: string, fallback: number): number {
  const value = params[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export const main = ({ replicad, params }: CadModelContext) => {
  const boardWidth = read(params, "boardWidth", 60);
  const boardHeight = read(params, "boardHeight", 40);
  const boardThickness = read(params, "boardThickness", 1.6);
  const wall = read(params, "wall", 2);
  const clearance = read(params, "clearance", 1);
  const floor = read(params, "floor", 2);
  const height = read(params, "height", 14);
  const fillet = read(params, "fillet", 0);
  const portDiameter = read(params, "portDiameter", 0);

  const outerWidth = boardWidth + 2 * clearance + 2 * wall;
  const outerHeight = boardHeight + 2 * clearance + 2 * wall;
  const depth = floor + boardThickness + height;
  const cavityDepth = depth - floor;

  let shell = replicad
    .makeBaseBox(outerWidth, outerHeight, depth)
    .cut(
      replicad
        .makeBaseBox(outerWidth - 2 * wall, outerHeight - 2 * wall, cavityDepth)
        .translate(0, 0, floor),
    );

  // A fillet wider than half the wall eats the inner corner, so keep it inside both.
  const radius = Math.min(fillet, wall * 0.9);
  if (radius > 0) {
    shell = shell.fillet(radius, (edge) => edge.inDirection("Z"));
  }

  if (portDiameter > 0) {
    const halfDepth = depth / 2;
    const port = replicad.makeCylinder(
      portDiameter / 2,
      wall + clearance + 2,
      [0, -(outerHeight / 2) - 0.5, halfDepth],
      [0, 1, 0],
    );
    shell = shell.cut(port);
  }

  return shell;
};

/** Named so the file can be handed to the CLI as a model module. */
export const defaults = enclosureDefaults;

/** The same model as a module object, for callers that build models in memory. */
export const enclosureModel: CadModelModule = { defaults: enclosureDefaults, main };
