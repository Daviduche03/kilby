import { afterAll, describe, expect, it } from "vite-plus/test";

import { CadModelError } from "./model.ts";
import { createCadRunner } from "./runner.ts";
import type { CadRunner } from "./types.ts";

const CUBE = `
export const defaults = { size: 10 };
export const main = ({ replicad, params }) =>
  replicad.makeBaseBox(params.size, params.size, params.size);
`;

const runners: CadRunner[] = [];

function runner(options?: Parameters<typeof createCadRunner>[0]): CadRunner {
  const created = createCadRunner(options);
  runners.push(created);
  return created;
}

afterAll(async () => {
  await Promise.all(runners.map((created) => created.dispose()));
});

describe("createCadRunner", () => {
  it("renders on another thread and hands back typed arrays", async () => {
    const cad = runner();
    const model = await cad.render(CUBE, { size: 20 });

    expect(model.bounds.max.z).toBeCloseTo(20, 6);
    expect(model.mesh.positions).toBeInstanceOf(Float32Array);
    expect(model.mesh.indices).toBeInstanceOf(Uint32Array);
    expect(model.mesh.indices.length / 3).toBe(model.triangleCount);
  });

  it("answers an identical job from cache", async () => {
    const cad = runner();
    await cad.render(CUBE, { size: 20 });
    await cad.render(CUBE, { size: 20 });

    expect(cad.stats.misses).toBe(1);
    expect(cad.stats.hits).toBe(1);
  });

  it("treats parameters as part of the cache key, in any order", async () => {
    const cad = runner();
    await cad.render(CUBE, { size: 20 });
    await cad.render(CUBE, { size: 30 });
    expect(cad.stats.misses).toBe(2);

    const reordered = `
      export const defaults = { size: 10, wall: 2 };
      export const main = ({ replicad, params }) =>
        replicad.makeBaseBox(params.size, params.size, params.wall);
    `;
    await cad.render(reordered, { size: 10, wall: 2 });
    await cad.render(reordered, { wall: 2, size: 10 });
    expect(cad.stats.misses).toBe(3);
    expect(cad.stats.hits).toBe(1);
  });

  it("reports a bad parameter by phase, across the thread boundary", async () => {
    const cad = runner();
    const error = await cad.render(CUBE, { wlal: 3 }).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(CadModelError);
    expect((error as CadModelError).phase).toBe("params");
  });

  it("kills a model that never finishes instead of hanging the caller", async () => {
    // Long enough to cover a cold worker's OpenCascade boot, short enough to still catch a loop.
    const cad = runner({ timeoutMs: 3_000 });
    const spinning = `
      export const main = () => {
        for (;;) {}
      };
    `;
    const error = await cad.render(spinning, {}).catch((thrown: unknown) => thrown);
    expect((error as CadModelError).phase).toBe("timeout");

    // The dead thread is replaced, so the next job still gets an answer.
    const recovered = await cad.render(CUBE, { size: 10 });
    expect(recovered.triangleCount).toBeGreaterThan(0);
  });

  it("still solves when the host points the worker at a path that does not exist", async () => {
    // The packaged server resolves a sibling chunk; when that guess is wrong the tool must not die.
    const cad = runner({ workerEntry: "file:///nonexistent/cad-worker.mjs" });
    const model = await cad.render(CUBE, { size: 12 });
    expect(model.triangleCount).toBeGreaterThan(0);
    expect(model.bounds.max.z).toBeCloseTo(12, 6);
  });

  it("exports STL and STEP from the same source", async () => {
    const cad = runner();
    const stl = await cad.exportFile(CUBE, { size: 10 }, "stl", "cube");
    expect(stl.fileName).toBe("cube.stl");
    expect(stl.bytes.byteLength).toBeGreaterThan(84);

    const step = await cad.exportFile(CUBE, { size: 10 }, "step", "cube");
    expect(new TextDecoder().decode(step.bytes.slice(0, 12))).toBe("ISO-10303-21");
  });
});
