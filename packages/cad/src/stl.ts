import type { CadMesh } from "./types.ts";

/**
 * Binary STL: an 80 byte header, the facet count, then 50 bytes per triangle. Slicers read the
 * facet normal but recompute it anyway, so only the winding has to be right.
 */
export function encodeStl(mesh: CadMesh, name = "kilby"): ArrayBuffer {
  const triangleCount = mesh.indices.length / 3;
  const buffer = new ArrayBuffer(84 + triangleCount * 50);
  const view = new DataView(buffer);

  const header = `${name} · kilby`.slice(0, 80);
  for (let index = 0; index < header.length; index += 1) {
    view.setUint8(index, header.charCodeAt(index) & 0x7f);
  }
  view.setUint32(80, triangleCount, true);

  let offset = 84;
  const at = (vertex: number) => vertex * 3;

  for (let triangle = 0; triangle < triangleCount; triangle += 1) {
    const a = at(mesh.indices[triangle * 3] ?? 0);
    const b = at(mesh.indices[triangle * 3 + 1] ?? 0);
    const c = at(mesh.indices[triangle * 3 + 2] ?? 0);

    const ax = mesh.positions[a] ?? 0;
    const ay = mesh.positions[a + 1] ?? 0;
    const az = mesh.positions[a + 2] ?? 0;
    const bx = mesh.positions[b] ?? 0;
    const by = mesh.positions[b + 1] ?? 0;
    const bz = mesh.positions[b + 2] ?? 0;
    const cx = mesh.positions[c] ?? 0;
    const cy = mesh.positions[c + 1] ?? 0;
    const cz = mesh.positions[c + 2] ?? 0;

    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;

    for (const value of [
      nx / length,
      ny / length,
      nz / length,
      ax,
      ay,
      az,
      bx,
      by,
      bz,
      cx,
      cy,
      cz,
    ]) {
      view.setFloat32(offset, value, true);
      offset += 4;
    }
    view.setUint16(offset, 0, true);
    offset += 2;
  }

  return buffer;
}
