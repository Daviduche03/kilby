/** Sheet size in millimetres, centred on the origin; the drawing surface is this times PPM. */
export const CANVAS_PPM = 5;
export const CANVAS_SHEET_WIDTH = 140;
export const CANVAS_SHEET_HEIGHT = 100;
/** 50 mil, the pitch schematic pins and placed parts are laid out on. */
export const CANVAS_GRID_MM = 1.27;

export interface CanvasBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export const CANVAS_SHEET_BOUNDS: CanvasBounds = {
  minX: -CANVAS_SHEET_WIDTH / 2,
  maxX: CANVAS_SHEET_WIDTH / 2,
  minY: -CANVAS_SHEET_HEIGHT / 2,
  maxY: CANVAS_SHEET_HEIGHT / 2,
};

export const canvasToPx = {
  x: (mm: number) => (mm + CANVAS_SHEET_WIDTH / 2) * CANVAS_PPM,
  y: (mm: number) => (CANVAS_SHEET_HEIGHT / 2 - mm) * CANVAS_PPM,
};

export const canvasToMm = {
  x: (px: number) => px / CANVAS_PPM - CANVAS_SHEET_WIDTH / 2,
  y: (px: number) => CANVAS_SHEET_HEIGHT / 2 - px / CANVAS_PPM,
};
