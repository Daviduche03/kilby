import { CANVAS_GRID_MM, CANVAS_SHEET_HEIGHT, CANVAS_SHEET_WIDTH } from "./canvasLayout.ts";
import { symbolMeta } from "./canvasSymbols.ts";

/** The generic IC box the Canvas draws when a part has no library symbol. */
export const CANVAS_DEFAULT_BOX_MM = 12;
/** Keep parts clear of the sheet edge so labels and pins stay visible. */
const CANVAS_MARGIN_MM = 4;

export const CANVAS_MAX_PARTS = 200;
export const CANVAS_MAX_WIRES = 500;

const snapCanvasMm = (mm: number): number => Math.round(mm / CANVAS_GRID_MM) * CANVAS_GRID_MM;

export function clampCanvasX(mm: number): number {
  const limit = CANVAS_SHEET_WIDTH / 2 - CANVAS_MARGIN_MM;
  return snapCanvasMm(Math.min(limit, Math.max(-limit, Number.isFinite(mm) ? mm : 0))) || 0;
}

export function clampCanvasY(mm: number): number {
  const limit = CANVAS_SHEET_HEIGHT / 2 - CANVAS_MARGIN_MM;
  return snapCanvasMm(Math.min(limit, Math.max(-limit, Number.isFinite(mm) ? mm : 0))) || 0;
}

/** Drawn size of a part, including the canvas's symbol scale. */
export function canvasPartSize(part: Pick<CanvasPlacement, "symbol" | "sizeMm">): number {
  return (
    (part.sizeMm ?? (part.symbol === "" ? CANVAS_DEFAULT_BOX_MM : symbolMeta(part.symbol).sizeMm)) *
    CANVAS_SYMBOL_SCALE
  );
}

/** Clamp a part centre so its whole drawn box, not just the centre, stays on the sheet. */
export function clampCanvasPartX(
  part: Pick<CanvasPlacement, "symbol" | "sizeMm">,
  mm: number,
): number {
  const limit = Math.max(0, CANVAS_SHEET_WIDTH / 2 - canvasPartSize(part) / 2 - 2);
  return snapCanvasMm(Math.min(limit, Math.max(-limit, Number.isFinite(mm) ? mm : 0))) || 0;
}

export function clampCanvasPartY(
  part: Pick<CanvasPlacement, "symbol" | "sizeMm">,
  mm: number,
): number {
  const limit = Math.max(0, CANVAS_SHEET_HEIGHT / 2 - canvasPartSize(part) / 2 - 2);
  return snapCanvasMm(Math.min(limit, Math.max(-limit, Number.isFinite(mm) ? mm : 0))) || 0;
}

/**
 * A readable starting position for a part added without coordinates: a row left to right, then a
 * new row below. Agents then refine the layout with explicit positions or `canvas_update`.
 */
export function autoPlaceCanvasPoint(index: number): { x: number; y: number } {
  const columns = 6;
  const column = index % columns;
  const row = Math.floor(index / columns);
  const x = -CANVAS_SHEET_WIDTH / 2 + 20 + column * 20;
  const y = CANVAS_SHEET_HEIGHT / 2 - 20 - row * 18;
  return { x: clampCanvasX(x), y: clampCanvasY(y) };
}

/** The schematic library ships at book scale; the canvas draws every symbol this much larger. */
export const CANVAS_SYMBOL_SCALE = 2.2;

export interface CanvasPlacement {
  readonly ref: string;
  readonly symbol: string;
  readonly x: number;
  readonly y: number;
  readonly sizeMm?: number | undefined;
}

/**
 * Pushes overlapping parts apart before they are wired. A model choosing coordinates often places
 * an LED on a resistor or a power flag on a header; a router cannot draw a clean wire through
 * that overlap, so resolve the collision once here instead.
 */
export function separateCanvasParts<T extends CanvasPlacement>(
  parts: ReadonlyArray<T>,
  options?: {
    readonly movable?: ReadonlySet<string> | undefined;
    /** Parts the caller placed at explicit coordinates; they never move. */
    readonly pinned?: ReadonlySet<string> | undefined;
    readonly clearanceMm?: number | undefined;
    readonly passes?: number | undefined;
    /** Expand the arrangement to use the sheet. Off when the caller chose the coordinates. */
    readonly spread?: boolean | undefined;
  },
): T[] {
  const clearance = options?.clearanceMm ?? 14;
  const passes = options?.passes ?? 24;
  const movable = options?.movable;
  const pinned = options?.pinned;
  // Explicit coordinates are intent, so a batch the model placed itself keeps its spacing. Only
  // the repair path, which has no coordinates to honour, still expands to fill the sheet.
  const spread = options?.spread ?? movable === undefined;
  const laidOut = parts.map((part) => ({ part, x: part.x, y: part.y }));
  const sizeOf = canvasPartSize;
  const canMove = (ref: string): boolean =>
    (movable === undefined || movable.has(ref)) && pinned?.has(ref) !== true;

  const resolveOverlaps = (rounds: number) => {
    for (let pass = 0; pass < rounds; pass += 1) {
      let moved = false;
      for (let left = 0; left < laidOut.length; left += 1) {
        for (let right = left + 1; right < laidOut.length; right += 1) {
          const a = laidOut[left]!;
          const b = laidOut[right]!;
          const aMovable = canMove(a.part.ref);
          const bMovable = canMove(b.part.ref);
          if (!aMovable && !bMovable) continue;
          const half = (sizeOf(a.part) + sizeOf(b.part)) / 2 + clearance;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const overlapX = half - Math.abs(dx);
          const overlapY = half - Math.abs(dy);
          if (overlapX <= 0 || overlapY <= 0) continue;
          // Push both parts apart by half unless one is fixed, along the axis that costs less.
          const share = aMovable && bMovable ? 0.5 : 1;
          if (overlapX < overlapY) {
            const shift = Math.sign(dx || 1) * overlapX * share;
            if (aMovable) a.x = clampCanvasPartX(a.part, a.x - shift);
            if (bMovable) b.x = clampCanvasPartX(b.part, b.x + shift);
          } else {
            const shift = Math.sign(dy || 1) * overlapY * share;
            if (aMovable) a.y = clampCanvasPartY(a.part, a.y - shift);
            if (bMovable) b.y = clampCanvasPartY(b.part, b.y + shift);
          }
          moved = true;
        }
      }
      if (!moved) break;
    }
  };

  resolveOverlaps(passes);
  // A model picks coordinates from the schematic's logic, not its whitespace. Spread the whole
  // arrangement around its centre so the drawing uses the sheet instead of huddling in the middle.
  const spreadTargets = spread ? laidOut.filter((part) => canMove(part.part.ref)) : [];
  if (spreadTargets.length >= 4) {
    const centreX = laidOut.reduce((sum, part) => sum + part.x, 0) / laidOut.length;
    const centreY = laidOut.reduce((sum, part) => sum + part.y, 0) / laidOut.length;
    const width =
      Math.max(...laidOut.map((part) => part.x)) - Math.min(...laidOut.map((part) => part.x));
    const height =
      Math.max(...laidOut.map((part) => part.y)) - Math.min(...laidOut.map((part) => part.y));
    // Expand a compact design to use the sheet, then stop. This also makes normalize idempotent
    // when a user closes and reopens the Canvas.
    const factorX = Math.min(1.6, 100 / Math.max(width, 1));
    const factorY = Math.min(1.6, 70 / Math.max(height, 1));
    for (const part of spreadTargets) {
      part.x = clampCanvasPartX(part.part, centreX + (part.x - centreX) * factorX);
      part.y = clampCanvasPartY(part.part, centreY + (part.y - centreY) * factorY);
    }
    // Spreading can push two neighbours back together at the sheet edge.
    resolveOverlaps(4);
  }

  return laidOut.map(({ part, x, y }) => ({ ...part, x, y })) as T[];
}
