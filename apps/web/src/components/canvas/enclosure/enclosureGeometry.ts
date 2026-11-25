export interface EnclosureParams {
  /** Board outline in millimetres, as the PCB house would draw it. */
  readonly boardWidth: number;
  readonly boardHeight: number;
  readonly boardThickness: number;
  /** Case wall thickness. */
  readonly wall: number;
  /** Gap between the board edge and the inner wall, so it drops in without force. */
  readonly clearance: number;
  /** Floor thickness under the board. */
  readonly floor: number;
  /** Open space above the board, for tall parts and the lid lip. */
  readonly height: number;
}

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Triangle {
  readonly a: Vec3;
  readonly b: Vec3;
  readonly c: Vec3;
}

export interface EnclosureModel {
  readonly triangles: readonly Triangle[];
  readonly outer: { readonly width: number; readonly height: number; readonly depth: number };
  readonly cavity: { readonly width: number; readonly height: number; readonly depth: number };
  readonly boardZ: number;
  readonly volumeMm3: number;
}

const MIN_DIMENSION = 0.4;

function clampDimension(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? Math.max(value, MIN_DIMENSION) : fallback;
}

/** Corners are given counter-clockwise as seen from outside, so the normal points outward. */
function quad(out: Triangle[], a: Vec3, b: Vec3, c: Vec3, d: Vec3): void {
  out.push({ a, b, c }, { a: a, b: c, c: d });
}

function box(
  out: Triangle[],
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
): void {
  const p = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
  quad(out, p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1));
  quad(out, p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), p(x1, y0, z0));
  quad(out, p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1));
  quad(out, p(x1, y1, z0), p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1));
  quad(out, p(x0, y1, z0), p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1));
  quad(out, p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), p(x1, y0, z1));
}

/**
 * An open-top case: a floor slab plus four walls, built as separate closed boxes. Slicers union
 * overlapping closed solids, so this needs no CSG and stays exact at any parameter values.
 */
export function buildEnclosure(params: EnclosureParams): EnclosureModel {
  const boardWidth = clampDimension(params.boardWidth, 60);
  const boardHeight = clampDimension(params.boardHeight, 40);
  const boardThickness = clampDimension(params.boardThickness, 1.6);
  const wall = clampDimension(params.wall, 2);
  const clearance = Math.max(Number.isFinite(params.clearance) ? params.clearance : 1, 0);
  const floor = clampDimension(params.floor, 2);
  const height = clampDimension(params.height, 14);

  const outerWidth = boardWidth + 2 * clearance + 2 * wall;
  const outerHeight = boardHeight + 2 * clearance + 2 * wall;
  const depth = floor + boardThickness + height;
  const outerX = outerWidth / 2;
  const outerY = outerHeight / 2;
  const bodyRise = depth - floor;

  const triangles: Triangle[] = [];
  box(triangles, -outerX, outerX, -outerY, outerY, 0, floor);
  box(triangles, -outerX, -outerX + wall, -outerY, outerY, floor, depth);
  box(triangles, outerX - wall, outerX, -outerY, outerY, floor, depth);
  box(triangles, -outerX + wall, outerX - wall, -outerY, -outerY + wall, floor, depth);
  box(triangles, -outerX + wall, outerX - wall, outerY - wall, outerY, floor, depth);

  const sideWallVolume = wall * outerHeight * bodyRise;
  const endWallVolume = (outerWidth - 2 * wall) * wall * bodyRise;
  const volumeMm3 = outerWidth * outerHeight * floor + 2 * sideWallVolume + 2 * endWallVolume;

  return {
    triangles,
    outer: { width: outerWidth, height: outerHeight, depth },
    cavity: { width: outerWidth - 2 * wall, height: outerHeight - 2 * wall, depth: depth - floor },
    boardZ: floor + boardThickness,
    volumeMm3,
  };
}

function normal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = c.z - a.z;
  const x = uy * vz - uz * vy;
  const y = uz * vx - ux * vz;
  const z = ux * vy - uy * vx;
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
}

/** Binary STL: 80-byte header, triangle count, then 50 bytes per facet. */
export function encodeStl(triangles: readonly Triangle[], name = "kilby-case"): ArrayBuffer {
  const buffer = new ArrayBuffer(84 + triangles.length * 50);
  const view = new DataView(buffer);
  const header = `${name} · kilby enclosure`.slice(0, 80);
  for (let index = 0; index < header.length; index += 1) {
    view.setUint8(index, header.charCodeAt(index) & 0x7f);
  }
  view.setUint32(80, triangles.length, true);

  let offset = 84;
  for (const triangle of triangles) {
    const n = normal(triangle.a, triangle.b, triangle.c);
    for (const value of [n.x, n.y, n.z]) {
      view.setFloat32(offset, value, true);
      offset += 4;
    }
    for (const point of [triangle.a, triangle.b, triangle.c]) {
      for (const value of [point.x, point.y, point.z]) {
        view.setFloat32(offset, value, true);
        offset += 4;
      }
    }
    view.setUint16(offset, 0, true);
    offset += 2;
  }
  return buffer;
}

/** PLA is ~1.24 g/cm³; good enough to say whether a spool is needed. */
export function estimateGrams(volumeMm3: number, density = 1.24): number {
  return (volumeMm3 / 1000) * density;
}
