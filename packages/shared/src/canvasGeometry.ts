import type { CanvasPart, CanvasPin, CanvasRotation } from "@kilby/contracts";
import { getSvg, symbols } from "schematic-symbols";

import { CANVAS_DEFAULT_BOX_MM, CANVAS_SYMBOL_SCALE } from "./canvasModel.ts";
import { symbolMeta } from "./canvasSymbols.ts";

export interface CanvasPoint {
  readonly x: number;
  readonly y: number;
}

export interface CanvasBox {
  readonly width: number;
  readonly height: number;
}

interface SymbolBox extends CanvasBox {
  readonly minX: number;
  readonly minY: number;
}

const boxes = new Map<string, SymbolBox>();

const symbolBox = (symbolName: string): SymbolBox => {
  const cached = boxes.get(symbolName);
  if (cached !== undefined) return cached;
  const symbol = symbols[symbolName as keyof typeof symbols];
  const fallback: SymbolBox = { minX: -1, minY: -1, width: 2, height: 2 };
  if (!symbol) return fallback;
  const viewBox = getSvg(symbol)
    .match(/viewBox="([^"]+)"/)?.[1]
    ?.split(/\s+/)
    .map(Number);
  const box =
    viewBox && viewBox.length === 4
      ? {
          minX: viewBox[0]!,
          minY: viewBox[1]!,
          width: viewBox[2]! || 1,
          height: viewBox[3]! || 1,
        }
      : fallback;
  boxes.set(symbolName, box);
  return box;
};

/** The drawn size of a symbol's content box at the canvas's display scale. */
function symbolContentSize(symbolName: string, sizeMm: number): CanvasBox {
  const box = symbolBox(symbolName);
  const aspect = box.width / box.height;
  return aspect >= 1
    ? { width: sizeMm, height: sizeMm / aspect }
    : { width: sizeMm * aspect, height: sizeMm };
}

/** Where a pin sits inside a symbol drawn at `sizeMm`, relative to its centre. */
function pinOffsetMm(
  symbolName: string,
  pin: { readonly x: number; readonly y: number },
  sizeMm: number,
): CanvasPoint {
  const box = symbolBox(symbolName);
  const fractionX = (pin.x - box.minX) / box.width;
  const fractionY = (pin.y - box.minY) / box.height;
  const aspect = box.width / box.height;
  const contentWidth = aspect >= 1 ? sizeMm : sizeMm * aspect;
  const contentHeight = aspect >= 1 ? sizeMm / aspect : sizeMm;
  return {
    x: (fractionX - 0.5) * contentWidth,
    y: (0.5 - fractionY) * contentHeight,
  };
}

const MIN_BOX_MM = 2.5;

/** The size a part is drawn at: its own size when set, otherwise its symbol family's. */
export function partSize(part: Pick<CanvasPart, "symbol" | "sizeMm">): number {
  const base =
    part.sizeMm ?? (part.symbol === "" ? CANVAS_DEFAULT_BOX_MM : symbolMeta(part.symbol).sizeMm);
  return base * CANVAS_SYMBOL_SCALE;
}

/** Drawn box for one part in millimetres, matching the symbol's own aspect. */
export function partBox(part: Pick<CanvasPart, "symbol" | "sizeMm">): CanvasBox {
  if (part.symbol === "") {
    const size = partSize(part);
    return { width: size, height: size };
  }
  const box = symbolContentSize(part.symbol, partSize(part));
  return {
    width: Math.max(MIN_BOX_MM, box.width),
    height: Math.max(MIN_BOX_MM, box.height),
  };
}

const CLOCKWISE_FACING: Record<CanvasPin["facing"], CanvasPin["facing"]> = {
  up: "right",
  right: "down",
  down: "left",
  left: "up",
};

function rotateOffset(offset: CanvasPoint, rotation: CanvasRotation): CanvasPoint {
  switch (rotation) {
    case 90:
      return { x: offset.y, y: -offset.x };
    case 180:
      return { x: -offset.x, y: -offset.y };
    case 270:
      return { x: -offset.y, y: offset.x };
    default:
      return offset;
  }
}

export function pinOffset(part: CanvasPart, pin: CanvasPin): CanvasPoint {
  const offset =
    part.symbol === "" ? { x: pin.x, y: pin.y } : pinOffsetMm(part.symbol, pin, partSize(part));
  return rotateOffset(offset, part.rotation ?? 0);
}

/** The direction a wire leaves a pin, turned with the part so routing still starts outward. */
export function pinFacing(part: CanvasPart, pin: CanvasPin): CanvasPin["facing"] {
  let facing = pin.facing;
  for (let step = (part.rotation ?? 0) / 90; step > 0; step -= 1) {
    facing = CLOCKWISE_FACING[facing];
  }
  return facing;
}

export function pinPoint(part: CanvasPart, pin: CanvasPin): CanvasPoint {
  const offset = pinOffset(part, pin);
  return { x: part.x + offset.x, y: part.y + offset.y };
}

export function pinKey(part: CanvasPart, pin: CanvasPin): string {
  return `${part.ref}.${pin.name}`;
}

/** The annotation for a part: its ref, plus its value when that says something new. */
export function canvasPartLabel(part: Pick<CanvasPart, "ref" | "value">): string {
  const value = part.value.trim();
  return value === "" || value === part.ref ? part.ref : `${part.ref} ${value}`;
}

/** Axis-aligned part extents in millimetres, with rotation applied. */
export function partBoundsMm(part: CanvasPart): {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
} {
  const box = partBox(part);
  const turned = (part.rotation ?? 0) % 180 !== 0;
  const width = turned ? box.height : box.width;
  const height = turned ? box.width : box.height;
  return {
    left: part.x - width / 2,
    right: part.x + width / 2,
    top: part.y + height / 2,
    bottom: part.y - height / 2,
  };
}

const symbolMarkupCache = new Map<string, string>();

/** The symbol markup with its own text placeholders removed, ready to nest in the sheet. */
export function symbolMarkup(symbolName: string): string {
  const cached = symbolMarkupCache.get(symbolName);
  if (cached !== undefined) return cached;
  const symbol = symbols[symbolName as keyof typeof symbols];
  if (!symbol) return "";
  const markup = getSvg(symbol)
    .replace(/<text[\s\S]*?<\/text>/g, "")
    .replace(/<text[^>]*\/>/g, "")
    .replace(/width="[^"]*"/, "")
    .replace(/height="[^"]*"/, "")
    .replaceAll('stroke="black"', 'stroke="currentColor"')
    .replaceAll('fill="black"', 'fill="currentColor"');
  symbolMarkupCache.set(symbolName, markup);
  return markup;
}
