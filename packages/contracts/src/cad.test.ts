import { describe, expect, it } from "vite-plus/test";

import { decodeCadMesh, type CadMeshPayload } from "./cad.ts";

function payload(positions: Float32Array, indices: Uint32Array): CadMeshPayload {
  return {
    positions: new Uint8Array(positions.buffer),
    indices: new Uint8Array(indices.buffer),
    bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    volumeMm3: 1,
    triangleCount: indices.length / 3,
    diagnostics: [],
  };
}

describe("decodeCadMesh", () => {
  it("views the buffers without copying", () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const indices = new Uint32Array([0, 1, 2]);
    const view = decodeCadMesh(payload(positions, indices));
    expect(Array.from(view.positions)).toEqual(Array.from(positions));
    expect(Array.from(view.indices)).toEqual([0, 1, 2]);
    expect(view.positions.buffer).toBe(positions.buffer);
  });

  it("refuses positions that are not three floats per vertex", () => {
    const broken = payload(new Float32Array([0, 0]), new Uint32Array([0, 1, 2]));
    expect(() => decodeCadMesh(broken)).toThrowError(/float32 xyz/);
  });

  it("refuses a triangle count that disagrees with the index buffer", () => {
    const broken = {
      ...payload(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), new Uint32Array([0, 1, 2])),
      triangleCount: 4,
    };
    expect(() => decodeCadMesh(broken)).toThrowError(/carries 1/);
  });
});
