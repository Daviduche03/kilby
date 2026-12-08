import { useEffect, useRef, useState } from "react";
import {
  CANVAS_PPM,
  CANVAS_SHEET_BOUNDS,
  CANVAS_SHEET_HEIGHT,
  CANVAS_SHEET_WIDTH,
  type CanvasBounds,
} from "@kilby/shared/canvasLayout";
import { cn } from "~/lib/utils";

export interface CanvasView {
  scale: number;
  x: number;
  y: number;
}

export {
  CANVAS_PPM,
  CANVAS_SHEET_BOUNDS,
  CANVAS_SHEET_HEIGHT,
  CANVAS_SHEET_WIDTH,
  type CanvasBounds,
};

export const CANVAS_FIT: CanvasView = { scale: 1, x: 0, y: 0 };
const MIN_SCALE = 0.35;
const MAX_SCALE = 8;

/**
 * A view that centres `bounds` in the stage. The sheet is laid out centred before the stage
 * transform, so the translate has to cancel that offset or a fresh panel opens on empty grid.
 */
export function fitCanvasView(
  bounds: CanvasBounds,
  stageWidth: number,
  stageHeight: number,
  marginMm = 14,
): CanvasView {
  const sheetWidthPx = CANVAS_SHEET_WIDTH * CANVAS_PPM;
  const sheetHeightPx = CANVAS_SHEET_HEIGHT * CANVAS_PPM;
  const sheetLeft = (stageWidth - sheetWidthPx) / 2;
  const sheetTop = (stageHeight - sheetHeightPx) / 2;
  const widthPx = Math.max(1, (bounds.maxX - bounds.minX + marginMm * 2) * CANVAS_PPM);
  const heightPx = Math.max(1, (bounds.maxY - bounds.minY + marginMm * 2) * CANVAS_PPM);
  const scale = clampScale(Math.min(stageWidth / widthPx, stageHeight / heightPx));
  const centreX = ((bounds.minX + bounds.maxX) / 2 + CANVAS_SHEET_WIDTH / 2) * CANVAS_PPM;
  const centreY = (CANVAS_SHEET_HEIGHT / 2 - (bounds.minY + bounds.maxY) / 2) * CANVAS_PPM;
  return {
    scale,
    x: stageWidth / 2 - scale * (sheetLeft + centreX),
    y: stageHeight / 2 - scale * (sheetTop + centreY),
  };
}

const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));

function applyViewDom(
  next: CanvasView,
  liveViewRef: React.RefObject<CanvasView>,
  transformRef: React.RefObject<HTMLDivElement | null>,
  surfaceRef: React.RefObject<HTMLDivElement | null>,
) {
  liveViewRef.current = next;
  if (transformRef.current !== null) {
    transformRef.current.style.transform = `translate(${next.x}px, ${next.y}px) scale(${next.scale})`;
  }
  if (surfaceRef.current !== null) {
    const step = GRID_STEP * next.scale;
    surfaceRef.current.style.backgroundSize = `${step}px ${step}px`;
    surfaceRef.current.style.backgroundPosition = `${next.x}px ${next.y}px`;
  }
}

/** Zoom about a point in stage pixels, so the drawing stays under the cursor. */
export function zoomAt(
  view: CanvasView,
  nextScale: number,
  pointX: number,
  pointY: number,
): CanvasView {
  const scale = clampScale(nextScale);
  const ratio = scale / view.scale;
  return {
    scale,
    x: pointX - (pointX - view.x) * ratio,
    y: pointY - (pointY - view.y) * ratio,
  };
}

/**
 * A pan/zoom surface: the child keeps its layout size and is only transformed, so zooming never
 * reflows text or re-fetches geometry. No animation loop; every change renders from an input event.
 */
const GRID_STEP = 24;

/** The grid belongs to the canvas: it spans the viewport and moves with pan and zoom. */
function gridStyle(view: CanvasView): React.CSSProperties {
  const step = GRID_STEP * view.scale;
  const line = "color-mix(in srgb, currentColor 9%, transparent)";
  return {
    backgroundImage: `linear-gradient(to right, ${line} 1px, transparent 1px), linear-gradient(to bottom, ${line} 1px, transparent 1px)`,
    backgroundSize: `${step}px ${step}px`,
    backgroundPosition: `${view.x}px ${view.y}px`,
  };
}

export function CanvasStage(props: {
  view: CanvasView;
  onViewChange: (next: CanvasView) => void;
  onBackgroundClick?: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  const { view, onViewChange } = props;
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const transformRef = useRef<HTMLDivElement | null>(null);
  const liveViewRef = useRef<CanvasView>(view);
  const wheelCommitTimerRef = useRef<number | null>(null);
  const [panning, setPanning] = useState(false);
  const drag = useRef<{ pointerId: number; x: number; y: number; moved: boolean } | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps imperative pan/zoom DOM state aligned when the parent fits or zooms via buttons
  useEffect(() => {
    applyViewDom(view, liveViewRef, transformRef, surfaceRef);
  }, [view]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears pending wheel commit timer on unmount
  useEffect(() => {
    return () => {
      if (wheelCommitTimerRef.current !== null) {
        window.clearTimeout(wheelCommitTimerRef.current);
      }
    };
  }, []);

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    // Trackpad pinch arrives as ctrl+wheel, which the browser already scales down.
    const factor = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0022));
    const bounds = event.currentTarget.getBoundingClientRect();
    const current = liveViewRef.current;
    const next = zoomAt(
      current,
      current.scale * factor,
      event.clientX - bounds.left,
      event.clientY - bounds.top,
    );
    applyViewDom(next, liveViewRef, transformRef, surfaceRef);
    if (wheelCommitTimerRef.current !== null) {
      window.clearTimeout(wheelCommitTimerRef.current);
    }
    wheelCommitTimerRef.current = window.setTimeout(() => {
      wheelCommitTimerRef.current = null;
      onViewChange(liveViewRef.current);
    }, 80);
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    // A drag that starts on a part or a pin belongs to the design, not to the viewport.
    const onDesign = (event.target as Element).closest("[data-part], [data-pin]") !== null;
    if (onDesign) return;
    const middle = event.button === 1;
    if (!middle && event.button !== 0) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    setPanning(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;
    drag.current = {
      ...current,
      x: event.clientX,
      y: event.clientY,
      moved: current.moved || Math.abs(dx) + Math.abs(dy) > 1,
    };
    const base = liveViewRef.current;
    applyViewDom(
      { ...base, x: base.x + dx, y: base.y + dy },
      liveViewRef,
      transformRef,
      surfaceRef,
    );
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setPanning(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    // A press that never moved is a background click, which clears the selection.
    if (!current.moved) {
      props.onBackgroundClick?.();
      return;
    }
    onViewChange(liveViewRef.current);
  };

  return (
    <div
      ref={surfaceRef}
      data-canvas-stage
      onWheel={handleWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={(event) => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const next = fitCanvasView(CANVAS_SHEET_BOUNDS, bounds.width, bounds.height);
        applyViewDom(next, liveViewRef, transformRef, surfaceRef);
        onViewChange(next);
      }}
      style={gridStyle(view)}
      className={cn(
        "relative min-h-0 flex-1 touch-none select-none overflow-hidden",
        panning ? "cursor-grabbing" : "cursor-grab",
        props.className,
      )}
    >
      <div
        ref={transformRef}
        className="absolute inset-0 origin-top-left"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
      >
        {props.children}
      </div>
    </div>
  );
}
