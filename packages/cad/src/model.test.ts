import { describe, expect, it } from "vite-plus/test";

import { CadModelError, exportStep, loadModel, resolveParams, runModel } from "./model.ts";
import { encodeStl } from "./stl.ts";
import { enclosureModel } from "./models/enclosure.ts";

const SOURCE = `
export const defaults = { size: 10 };
export const main = ({ replicad, params }) =>
  replicad.makeBaseBox(params.size, params.size, params.size);
`;

describe("resolveParams", () => {
  it("fills in defaults and keeps overrides of the same kind", () => {
    expect(resolveParams({ wall: 2, lid: true }, { wall: 3 })).toEqual({ wall: 3, lid: true });
  });

  it("rejects a parameter the model does not declare", () => {
    expect(() => resolveParams({ wall: 2 }, { wallThickness: 3 })).toThrowError(CadModelError);
  });

  it("rejects a value of the wrong kind", () => {
    expect(() => resolveParams({ wall: 2 }, { wall: "3" })).toThrowError(/expects a number/);
  });

  it("rejects a non-finite number", () => {
    expect(() => resolveParams({ wall: 2 }, { wall: Number.NaN })).toThrowError(/finite/);
  });
});

describe("loadModel", () => {
  it("accepts a function declaration for main", async () => {
    const model = await runModel(
      [
        "export const defaults = { size: 10 };",
        "export function main({ replicad, params }) {",
        "  return replicad.makeBaseBox(params.size, 5, 5);",
        "}",
      ].join("\n"),
      { size: 30 },
    );
    expect(model.bounds.max.x).toBeCloseTo(15, 6);
  });

  it("reports a syntax error as a load failure", async () => {
    const error = await runModel("export const main = ({;", {}).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(CadModelError);
    expect((error as CadModelError).phase).toBe("load");
  });

  it("evaluates a module and refuses one without main", async () => {
    await expect(loadModel("export const other = 1;")).rejects.toThrowError(/export a `main`/);
    const model = await loadModel(SOURCE);
    expect(typeof model.main).toBe("function");
  });
});

describe("runModel", () => {
  it("builds an enclosure at the requested board size", async () => {
    const model = await runModel(enclosureModel, { boardWidth: 80, boardHeight: 50 });

    expect(model.bounds.min.x).toBeCloseTo(-43, 6);
    expect(model.bounds.max.x).toBeCloseTo(43, 6);
    expect(model.bounds.max.y).toBeCloseTo(28, 6);
    expect(model.bounds.max.z).toBeCloseTo(2 + 1.6 + 14, 6);
    expect(model.triangleCount).toBeGreaterThan(100);
    expect(model.diagnostics).toEqual([]);
  });

  it("reports an empty shell as hollow, not as a solid block", async () => {
    const model = await runModel(enclosureModel, {});
    const box =
      (model.bounds.max.x - model.bounds.min.x) *
      (model.bounds.max.y - model.bounds.min.y) *
      (model.bounds.max.z - model.bounds.min.z);
    expect(model.volumeMm3).toBeGreaterThan(0);
    expect(model.volumeMm3).toBeLessThan(box * 0.5);
  });

  it("meshes a filleted model with more triangles than a sharp one", async () => {
    const sharp = await runModel(enclosureModel, { fillet: 0 });
    const round = await runModel(enclosureModel, { fillet: 2 });
    expect(round.triangleCount).toBeGreaterThan(sharp.triangleCount);
  });

  it("builds a model supplied as source text", async () => {
    const model = await runModel(SOURCE, { size: 20 });
    expect(model.bounds.max.x).toBeCloseTo(10, 6);
    expect(model.bounds.max.z).toBeCloseTo(20, 6);
  });

  it("names the phase a broken model failed in", async () => {
    const broken = `
      export const main = () => { throw new Error("no ground plane"); };
    `;
    const error = await runModel(broken, {}).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(CadModelError);
    expect((error as CadModelError).phase).toBe("build");
    expect((error as CadModelError).message).toMatch(/no ground plane/);
  });
});

describe("encodeStl", () => {
  it("writes one facet per triangle", async () => {
    const model = await runModel(SOURCE, { size: 10 });
    const buffer = encodeStl(model.mesh, "cube");
    expect(buffer.byteLength).toBe(84 + model.triangleCount * 50);
    expect(new DataView(buffer).getUint32(80, true)).toBe(model.triangleCount);
  });
});

describe("exportStep", () => {
  it("produces a STEP file, not a mesh dump", async () => {
    const buffer = await exportStep(enclosureModel, {});
    const header = new TextDecoder().decode(buffer.slice(0, 12));
    expect(header).toBe("ISO-10303-21");
    expect(buffer.byteLength).toBeGreaterThan(1024);
  });
});
