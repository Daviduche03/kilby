import { child, children, numberAt } from "./sexpr.ts";
import type { SExprList } from "./sexpr.ts";

export interface KicadPoint {
  x: number;
  y: number;
}

export interface KicadBoundingBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface KicadPlacement extends KicadPoint {
  /** Degrees, counter-clockwise as drawn. */
  rotation: number;
}

/**
 * Angles in `.kicad_sch` and `.kicad_pcb` are degrees. Legacy `.brd` and `.kicad_mod` files wrote
 * deci-degrees, and no real angle exceeds 360, so a larger magnitude is scaled down.
 */
export function rotationDegrees(raw: number): number {
  const degrees = Math.abs(raw) > 360 ? raw / 10 : raw;
  return ((degrees % 360) + 360) % 360;
}

/** `(at x y [rotation])`, in millimetres. */
export function readPlacement(node: SExprList, name = "at"): KicadPlacement | undefined {
  const at = child(node, name);
  if (!at) return undefined;
  const x = numberAt(at, 1);
  const y = numberAt(at, 2);
  if (x === undefined || y === undefined) return undefined;
  return { x, y, rotation: rotationDegrees(numberAt(at, 3) ?? 0) };
}

/** Points of a `(pts (xy x y) ...)` list. */
export function readXyPoints(node: SExprList | undefined): KicadPoint[] {
  if (!node) return [];
  const points: KicadPoint[] = [];
  for (const xy of children(node, "xy")) {
    const x = numberAt(xy, 1);
    const y = numberAt(xy, 2);
    if (x !== undefined && y !== undefined) points.push({ x, y });
  }
  return points;
}

export function boundsFromPoints(points: readonly KicadPoint[]): KicadBoundingBox | undefined {
  let bounds: KicadBoundingBox | undefined;
  for (const point of points) {
    bounds ??= { minX: point.x, minY: point.y, maxX: point.x, maxY: point.y };
    bounds = {
      minX: Math.min(bounds.minX, point.x),
      minY: Math.min(bounds.minY, point.y),
      maxX: Math.max(bounds.maxX, point.x),
      maxY: Math.max(bounds.maxY, point.y),
    };
  }
  return bounds;
}

export function boundsCenter(bounds: KicadBoundingBox): KicadPoint {
  return { x: (bounds.minX + bounds.maxX) / 2, y: (bounds.minY + bounds.maxY) / 2 };
}

export function boundsWidth(bounds: KicadBoundingBox): number {
  return bounds.maxX - bounds.minX;
}

export function boundsHeight(bounds: KicadBoundingBox): number {
  return bounds.maxY - bounds.minY;
}

/**
 * KiCad's board frame is y-down, so a positive KiCad angle turns counter-clockwise on screen.
 */
export function rotatePoint(point: KicadPoint, degrees: number): KicadPoint {
  if (degrees === 0) return point;
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: point.x * cos + point.y * sin, y: -point.x * sin + point.y * cos };
}

/** Local footprint geometry to board coordinates. */
export function transformPoint(point: KicadPoint, placement: KicadPlacement): KicadPoint {
  const rotated = rotatePoint(point, placement.rotation);
  return { x: rotated.x + placement.x, y: rotated.y + placement.y };
}

/** The axis-aligned box around a rotated local box. */
export function transformBounds(
  bounds: KicadBoundingBox,
  placement: KicadPlacement,
): KicadBoundingBox {
  const corners: KicadPoint[] = [
    { x: bounds.minX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.minY },
    { x: bounds.maxX, y: bounds.maxY },
    { x: bounds.minX, y: bounds.maxY },
  ];
  const transformed = boundsFromPoints(corners.map((corner) => transformPoint(corner, placement)));
  return transformed ?? bounds;
}
