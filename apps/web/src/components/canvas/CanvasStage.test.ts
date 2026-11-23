import { describe, expect, it } from "vite-plus/test";

import { CANVAS_PPM, CANVAS_SHEET_HEIGHT, CANVAS_SHEET_WIDTH, fitCanvasView } from "./CanvasStage";

const centreOnStage = (view: ReturnType<typeof fitCanvasView>, width: number, height: number) => {
  const sheetWidth = CANVAS_SHEET_WIDTH * CANVAS_PPM;
  const sheetHeight = CANVAS_SHEET_HEIGHT * CANVAS_PPM;
  return {
    x: view.x + view.scale * ((width - sheetWidth) / 2 + (CANVAS_SHEET_WIDTH / 2) * CANVAS_PPM),
    y: view.y + view.scale * ((height - sheetHeight) / 2 + (CANVAS_SHEET_HEIGHT / 2) * CANVAS_PPM),
  };
};

describe("fitCanvasView", () => {
  it("centres the design in the stage instead of leaving it at the sheet edge", () => {
    const view = fitCanvasView({ minX: -40, maxX: 40, minY: -28, maxY: 28 }, 1000, 600);
    expect(centreOnStage(view, 1000, 600)).toMatchObject({ x: 500, y: 300 });
  });

  it("scales a design up to the stage while keeping the margin", () => {
    const view = fitCanvasView({ minX: -14, maxX: 14, minY: -10, maxY: 10 }, 1000, 600);
    expect(view.scale).toBeGreaterThan(1);
    expect(centreOnStage(view, 1000, 600)).toMatchObject({ x: 500, y: 300 });
  });

  it("keeps the whole design plus margin inside the shorter stage axis", () => {
    const bounds = { minX: -40, maxX: 40, minY: -28, maxY: 28 };
    const view = fitCanvasView(bounds, 1000, 400);
    const drawnHeight = (bounds.maxY - bounds.minY + 16) * CANVAS_PPM * view.scale;
    expect(drawnHeight).toBeLessThanOrEqual(400);
  });
});
