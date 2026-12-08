import { useEffect, useRef, useState } from "react";
import { useGT } from "gt-react";
import { getSvg, symbols } from "schematic-symbols";

import { partBox, partSize, pinFacing, pinKey, pinOffset, pinPoint } from "./sampleCircuit";
import { withMirroredPins, type CanvasDocumentPart, type CanvasLabelSide } from "./canvasDocument";
import { canvasWireKey } from "./canvasPlayback";
import { CanvasSimOverlay } from "./simulation/CanvasSimOverlay";
import { useLiveSimulation } from "./simulation/useLiveSimulation";
import { routeMidpoint, routeToPoints, routeWire } from "@kilby/shared/canvasRouting";
import { buildCanvasWireGeometry, type CanvasWireGeometry } from "@kilby/shared/canvasSchematic";
import { CANVAS_PPM, CANVAS_SHEET_HEIGHT, CANVAS_SHEET_WIDTH } from "./CanvasStage";
import { canvasToMm, canvasToPx } from "@kilby/shared/canvasLayout";

/** Pixels per millimetre at 100% zoom. The stage applies zoom and pan on top. */
const PPM = CANVAS_PPM;
const SHEET_WIDTH = CANVAS_SHEET_WIDTH;
const SHEET_HEIGHT = CANVAS_SHEET_HEIGHT;

const cache = new Map<string, string>();

/** A symbol as standalone SVG sized by CSS, so it can live at any position without a page. */
function symbolMarkup(name: string): string {
  const hit = cache.get(name);
  if (hit) return hit;
  const symbol = symbols[name as keyof typeof symbols];
  if (!symbol) return "";
  const markup = getSvg(symbol)
    .replace(/<text[\s\S]*?<\/text>/g, "")
    .replace(/<text[^>]*\/>/g, "")
    .replace(/width="[^"]*"/, "")
    .replace(/height="[^"]*"/, "")
    .replaceAll('stroke="black"', 'stroke="currentColor"')
    .replaceAll('fill="black"', 'fill="currentColor"')
    .replace("<svg", '<svg class="size-full" preserveAspectRatio="xMidYMid meet"');
  cache.set(name, markup);
  return markup;
}

const toPx = canvasToPx;
const toMm = canvasToMm;

/** Design grid, 50 mil, the pitch schematic symbols are drawn on. */
const GRID_MM = 1.27;
const snap = (mm: number) => Math.round(mm / GRID_MM) * GRID_MM;

/** Gap between a part's box and its labels, so a label never sits on the body. */
const LABEL_CLEARANCE_MM = 2;

/** Ref then value, stacked down one side of the box and never over it. */
function labelBlockStyle(
  side: CanvasLabelSide,
  width: number,
  height: number,
): React.CSSProperties {
  const clearance = LABEL_CLEARANCE_MM * PPM;
  switch (side) {
    case "below":
      return {
        left: "50%",
        top: height + clearance,
        transform: "translate(-50%, 0)",
        alignItems: "center",
      };
    case "left":
      return {
        left: -clearance,
        top: "50%",
        transform: "translate(-100%, -50%)",
        alignItems: "flex-end",
      };
    case "right":
      return {
        left: width + clearance,
        top: "50%",
        transform: "translate(0, -50%)",
        alignItems: "flex-start",
      };
    default:
      return {
        left: "50%",
        top: -clearance,
        transform: "translate(-50%, -100%)",
        alignItems: "center",
      };
  }
}

const POWER_SYMBOL = /^(?:bridged_ground|digital_ground|ground|tilted_ground|vcc|rail)/;

/** A power symbol carries its rail on the pin side, so its labels start on the other side. */
function defaultLabelSide(part: CanvasDocumentPart): CanvasLabelSide {
  const power = POWER_SYMBOL.test(part.symbol);
  const rail = power && (part.pins[0] === undefined || pinFacing(part, part.pins[0]) === "up");
  return rail ? "below" : "above";
}

export function CanvasSchematicView(props: {
  parts: readonly CanvasDocumentPart[];
  wires: ReadonlyArray<readonly [string, string]>;
  selectedRef?: string | null;
  onSelectRef?: (ref: string | null, additive?: boolean) => void;
  selectedRefs?: readonly string[];
  selectedWire?: number | null;
  onSelectWire?: (index: number | null) => void;
  onDeleteSelection?: () => void;
  pendingPin?: string | null;
  onPinClick?: (key: string) => void;
  onMovePart?: (ref: string, x: number, y: number) => void;
  onDropSymbol?: (symbolName: string, x: number, y: number) => void;
  onResizePart?: (ref: string, sizeMm: number) => void;
  onSelectRefs?: (refs: readonly string[]) => void;
  /** Parts whose symbol is still drawing in. */
  drawingParts?: ReadonlySet<string>;
  /** Wires whose stroke is still drawing across the sheet, keyed by `canvasWireKey`. */
  drawingWires?: ReadonlySet<string>;
  /** Saved routing waypoints in sheet pixels, keyed by `canvasWireKey`. */
  bends?: Readonly<Record<string, { x: number; y: number }>>;
}) {
  const gt = useGT();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const pressRef = useRef<{ x: number; y: number } | null>(null);
  const previewPolylineRef = useRef<SVGPolylineElement | null>(null);
  const cursorFrameRef = useRef(0);
  const marqueeRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  // The drawing as it was when the drag began. Rerouting every wire per pointer frame is what made
  // a big sheet crawl, and only the wires at the part can move, so the rest are copied from here.
  const dragBaseRef = useRef<{ geometry: CanvasWireGeometry; ref: string } | null>(null);
  // A drag in this session wins over the saved waypoint until the document catches up.
  const [draggedBends, setDraggedBends] = useState<Record<string, { x: number; y: number }>>({});
  const live = useLiveSimulation(props.parts, props.wires, true);
  // Mirrors are folded into the pins, so every geometry call below sees the legs the user sees.
  const parts = props.parts.map(withMirroredPins);
  const partsByRef = new Map(parts.map((part) => [part.ref, part] as const));
  const selectedSet = props.selectedRefs ? new Set(props.selectedRefs) : null;

  const pinAt = (key: string) => {
    const dot = key.indexOf(".");
    if (dot <= 0) return null;
    const part = partsByRef.get(key.slice(0, dot));
    const pin = part?.pins.find((entry) => entry.name === key.slice(dot + 1));
    if (!part || !pin) return null;
    const point = pinPoint(part, pin);
    return { ...point, facing: pinFacing(part, pin) };
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears imperative wire preview and pending animation frame when wiring stops
  useEffect(() => {
    if (props.pendingPin === null || props.pendingPin === undefined) {
      if (cursorFrameRef.current !== 0) {
        window.cancelAnimationFrame(cursorFrameRef.current);
        cursorFrameRef.current = 0;
      }
      if (previewPolylineRef.current !== null) {
        previewPolylineRef.current.style.display = "none";
      }
    }
    return () => {
      if (cursorFrameRef.current !== 0) {
        window.cancelAnimationFrame(cursorFrameRef.current);
        cursorFrameRef.current = 0;
      }
    };
  }, [props.pendingPin]);

  const startDrag = (event: React.PointerEvent<HTMLDivElement>, part: CanvasDocumentPart) => {
    // A press that starts on a pin is the beginning of a connection, not a move.
    if ((event.target as Element).closest("[data-pin]")) return;
    if (!props.onMovePart) return;
    event.preventDefault();
    event.stopPropagation();
    const sheet = sheetRef.current;
    if (!sheet) return;
    const rect = sheet.getBoundingClientRect();
    const scale = rect.width / (SHEET_WIDTH * PPM);
    const grabX = (event.clientX - rect.left) / scale;
    const grabY = (event.clientY - rect.top) / scale;
    const offsetX = toPx.x(part.x) - grabX;
    const offsetY = toPx.y(part.y) - grabY;
    setDragging(part.ref);
    dragBaseRef.current = { geometry, ref: part.ref };

    let frame = 0;
    let pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const commit = () => {
      const next = {
        x: toMm.x(pointer.x / scale + offsetX),
        y: toMm.y(pointer.y / scale + offsetY),
      };
      props.onMovePart?.(part.ref, snap(next.x), snap(next.y));
    };
    const move = (moveEvent: PointerEvent) => {
      pointer = { x: moveEvent.clientX - rect.left, y: moveEvent.clientY - rect.top };
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        commit();
      });
    };
    const up = () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      dragBaseRef.current = null;
      setDragging(null);
      commit();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const hasDraggedBends = Object.keys(draggedBends).length > 0;
  const hasSavedBends = props.bends !== undefined && Object.keys(props.bends).length > 0;
  const bendOptions =
    hasDraggedBends || hasSavedBends
      ? {
          bendFor: (from: string, to: string) => {
            const key = canvasWireKey(from, to);
            return draggedBends[key] ?? props.bends?.[key] ?? null;
          },
        }
      : undefined;
  const dragBase = dragging === null ? null : dragBaseRef.current;
  const geometry = buildCanvasWireGeometry(
    parts,
    props.wires,
    dragBase === null
      ? bendOptions
      : { ...bendOptions, previous: dragBase.geometry, movedRefs: new Set([dragBase.ref]) },
  );
  const {
    wires,
    routes: wireRoutes,
    visibleSegments,
    busRouteIndices,
    junctionPoints,
    obstacles,
    connectionCount,
  } = geometry;

  const clearSelection = () => {
    props.onSelectRef?.(null);
    props.onSelectWire?.(null);
  };

  const handleSheetClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const press = pressRef.current;
    pressRef.current = null;
    // Only a press that stayed put clears: a drag ends with a click on the common ancestor.
    if (press && Math.abs(event.clientX - press.x) + Math.abs(event.clientY - press.y) > 2) return;
    clearSelection();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      clearSelection();
      return;
    }
    if (event.key !== "Delete" && event.key !== "Backspace") return;
    if (!props.onDeleteSelection) return;
    // Backspace would otherwise walk the browser history.
    event.preventDefault();
    props.onDeleteSelection();
  };

  const dragBend = (event: React.PointerEvent<SVGElement>, from: string, to: string) => {
    event.stopPropagation();
    event.preventDefault();
    const sheet = sheetRef.current;
    if (!sheet) return;
    const rect = sheet.getBoundingClientRect();
    const scale = rect.width / (SHEET_WIDTH * PPM);
    const key = canvasWireKey(from, to);
    const move = (moveEvent: PointerEvent) => {
      const px = (moveEvent.clientX - rect.left) / scale;
      const py = (moveEvent.clientY - rect.top) / scale;
      setDraggedBends((current) => ({ ...current, [key]: { x: px, y: py } }));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <div className="relative size-full overflow-hidden">
      <div className="absolute inset-0">
        <div
          ref={sheetRef}
          data-canvas-sheet
          tabIndex={0}
          className="absolute top-1/2 left-1/2 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
          style={{
            width: SHEET_WIDTH * PPM,
            height: SHEET_HEIGHT * PPM,
            transform: "translate(-50%, -50%)",
          }}
          onKeyDown={handleKeyDown}
          onClick={handleSheetClick}
          onPointerDownCapture={(event) => {
            pressRef.current = { x: event.clientX, y: event.clientY };
          }}
          onPointerUp={(event) => {
            // Focus follows the click so Delete and Escape act on what was clicked; pin buttons keep it.
            if ((event.target as Element).closest("button")) return;
            sheetRef.current?.focus({ preventScroll: true });
          }}
          onPointerMove={(event) => {
            const pendingKey = props.pendingPin;
            if (pendingKey === null || pendingKey === undefined) return;
            const rect = sheetRef.current?.getBoundingClientRect();
            if (!rect) return;
            const scale = rect.width / (SHEET_WIDTH * PPM);
            const targetX = (event.clientX - rect.left) / scale;
            const targetY = (event.clientY - rect.top) / scale;
            if (cursorFrameRef.current !== 0) {
              window.cancelAnimationFrame(cursorFrameRef.current);
            }
            cursorFrameRef.current = window.requestAnimationFrame(() => {
              cursorFrameRef.current = 0;
              const polyline = previewPolylineRef.current;
              const from = pinAt(pendingKey);
              if (polyline === null || from === null) return;
              const points = routeToPoints(
                routeWire({
                  from: {
                    x: toPx.x(from.x),
                    y: toPx.y(from.y),
                    facing: from.facing as "left" | "right" | "up" | "down",
                  },
                  fromRef: pendingKey.slice(0, pendingKey.indexOf(".")),
                  to: {
                    x: targetX,
                    y: targetY,
                    facing:
                      from.facing === "left"
                        ? "right"
                        : from.facing === "right"
                          ? "left"
                          : (from.facing as "left" | "right" | "up" | "down"),
                  },
                  toRef: "",
                  obstacles,
                  existing: wireRoutes,
                }),
              );
              polyline.setAttribute("points", points);
              polyline.style.display = "";
            });
          }}
          onPointerLeave={() => {
            if (cursorFrameRef.current !== 0) {
              window.cancelAnimationFrame(cursorFrameRef.current);
              cursorFrameRef.current = 0;
            }
            if (previewPolylineRef.current !== null) {
              previewPolylineRef.current.style.display = "none";
            }
          }}
          onPointerDown={(event) => {
            if ((event.target as Element).closest("[data-part],[data-pin]")) return;
            const rect = sheetRef.current?.getBoundingClientRect();
            if (!rect) return;
            const scale = rect.width / (SHEET_WIDTH * PPM);
            const originX = (event.clientX - rect.left) / scale;
            const originY = (event.clientY - rect.top) / scale;
            let moved = false;
            let latestBox: { x: number; y: number; w: number; h: number } | null = null;
            const move = (moveEvent: PointerEvent) => {
              const x = (moveEvent.clientX - rect.left) / scale;
              const y = (moveEvent.clientY - rect.top) / scale;
              if (Math.abs(x - originX) + Math.abs(y - originY) < 4) return;
              moved = true;
              latestBox = {
                x: Math.min(originX, x),
                y: Math.min(originY, y),
                w: Math.abs(x - originX),
                h: Math.abs(y - originY),
              };
              const boxEl = marqueeRef.current;
              if (boxEl !== null) {
                boxEl.style.display = "block";
                boxEl.style.left = `${latestBox.x}px`;
                boxEl.style.top = `${latestBox.y}px`;
                boxEl.style.width = `${latestBox.w}px`;
                boxEl.style.height = `${latestBox.h}px`;
              }
            };
            const up = () => {
              window.removeEventListener("pointermove", move);
              window.removeEventListener("pointerup", up);
              if (marqueeRef.current !== null) {
                marqueeRef.current.style.display = "none";
              }
              if (latestBox && moved) {
                const box = latestBox;
                const hits = parts
                  .filter((part) => {
                    const size = partBox(part);
                    const cx = toPx.x(part.x);
                    const cy = toPx.y(part.y);
                    return (
                      cx + (size.width * PPM) / 2 > box.x &&
                      cx - (size.width * PPM) / 2 < box.x + box.w &&
                      cy + (size.height * PPM) / 2 > box.y &&
                      cy - (size.height * PPM) / 2 < box.y + box.h
                    );
                  })
                  .map((part) => part.ref);
                props.onSelectRefs?.(hits);
              } else if (!moved) {
                props.onSelectRefs?.([]);
              }
            };
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            const name = event.dataTransfer.getData("text/canvas-symbol");
            const rect = sheetRef.current?.getBoundingClientRect();
            if (!name || !rect) return;
            const scale = rect.width / (SHEET_WIDTH * PPM);
            props.onDropSymbol?.(
              name,
              snap(toMm.x((event.clientX - rect.left) / scale)),
              snap(toMm.y((event.clientY - rect.top) / scale)),
            );
          }}
        >
          <svg
            className="pointer-events-none absolute inset-0 overflow-visible"
            width={SHEET_WIDTH * PPM}
            height={SHEET_HEIGHT * PPM}
          >
            <rect
              x={toPx.x(-SHEET_WIDTH / 2)}
              y={toPx.y(SHEET_HEIGHT / 2)}
              width={SHEET_WIDTH * PPM}
              height={SHEET_HEIGHT * PPM}
              className="fill-background/20 stroke-border/50"
              strokeWidth={1}
            />
            {wires.map((wire, index) => {
              return (
                // A fat transparent line under each wire gives the thin drawing a clickable target.
                <polyline
                  key={`hit-${wire.from.x}:${wire.from.y}-${wire.to.x}:${wire.to.y}`}
                  points={routeToPoints(wireRoutes[index]!)}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={10}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  style={{ pointerEvents: "all" }}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onSelectWire?.(props.selectedWire === wire.source ? null : wire.source);
                  }}
                />
              );
            })}
            {visibleSegments.map((segment) => {
              let selected = false;
              let animating = false;
              let isBus = false;
              for (const index of segment.routes) {
                if (busRouteIndices.has(index)) isBus = true;
                const wire = wires[index]!;
                if (props.selectedWire === wire.source) selected = true;
                if (!animating && props.drawingWires !== undefined) {
                  for (const source of wire.sources) {
                    const pair = props.wires[source];
                    if (
                      pair !== undefined &&
                      props.drawingWires.has(canvasWireKey(pair[0], pair[1]))
                    ) {
                      animating = true;
                      break;
                    }
                  }
                }
              }
              return (
                <line
                  key={`${segment.from.x},${segment.from.y}|${segment.to.x},${segment.to.y}`}
                  x1={segment.from.x}
                  y1={segment.from.y}
                  x2={segment.to.x}
                  y2={segment.to.y}
                  pathLength={1}
                  stroke="var(--color-success-foreground)"
                  strokeWidth={selected ? 3.5 : 2}
                  strokeLinecap="round"
                  className={
                    animating && isBus
                      ? "canvas-wire-draw canvas-power-bus"
                      : animating
                        ? "canvas-wire-draw"
                        : isBus
                          ? "canvas-power-bus"
                          : ""
                  }
                />
              );
            })}
            {props.selectedWire !== null && props.selectedWire !== undefined
              ? wires.map((wire, index) => {
                  if (props.selectedWire !== wire.source) return null;
                  const wireKey = canvasWireKey(wire.fromKey, wire.toKey);
                  const at =
                    draggedBends[wireKey] ??
                    props.bends?.[wireKey] ??
                    routeMidpoint(wireRoutes[index]!);
                  return (
                    <circle
                      key={`bend-${wireKey}`}
                      cx={at.x}
                      cy={at.y}
                      r={3}
                      fill="transparent"
                      stroke="var(--color-success-foreground)"
                      strokeWidth={1.2}
                      className="cursor-move"
                      style={{ pointerEvents: "all" }}
                      onPointerDown={(event) => dragBend(event, wire.fromKey, wire.toKey)}
                      onClick={(event) => event.stopPropagation()}
                    />
                  );
                })
              : null}
            {[...junctionPoints.entries()]
              .filter(([, junction]) => junction.count > 2)
              .map(([key, junction]) => (
                <circle
                  key={`junction-${key}`}
                  cx={junction.point.x}
                  cy={junction.point.y}
                  r={2.6}
                  fill="var(--color-success-foreground)"
                />
              ))}
          </svg>

          <svg className="pointer-events-none absolute inset-0 overflow-visible" aria-hidden>
            <polyline
              ref={previewPolylineRef}
              fill="none"
              stroke="var(--color-success-foreground)"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              strokeLinejoin="round"
              style={{ display: "none" }}
            />
          </svg>

          <CanvasSimOverlay
            parts={parts}
            wires={props.wires}
            result={live.result}
            geometry={geometry}
            ppm={PPM}
            toPx={toPx}
          />

          <div
            ref={marqueeRef}
            aria-hidden
            className="pointer-events-none absolute hidden border border-info/70 bg-info/10"
          />

          {parts.map((part) => {
            const selected =
              selectedSet !== null ? selectedSet.has(part.ref) : part.ref === props.selectedRef;
            const drawing = props.drawingParts?.has(part.ref) === true;
            const box = partBox(part);
            const labelSide = part.labelSide ?? defaultLabelSide(part);
            return (
              <div
                key={part.ref}
                data-part={part.ref}
                onPointerDown={(event) => startDrag(event, part)}
                onClick={(event) => {
                  event.stopPropagation();
                  props.onSelectRef?.(
                    selected && (props.selectedRefs?.length ?? 0) <= 1 ? null : part.ref,
                    event.metaKey || event.ctrlKey || event.shiftKey,
                  );
                }}
                className={
                  "group absolute cursor-move " +
                  (selected ? "rounded-sm outline outline-2 outline-info/70" : "")
                }
                style={{
                  left: toPx.x(part.x),
                  top: toPx.y(part.y),
                  width: box.width * PPM,
                  height: box.height * PPM,
                  transform: "translate(-50%, -50%)",
                  opacity: dragging === part.ref ? 0.75 : 1,
                }}
              >
                {part.symbol === "" ? (
                  <div
                    className={
                      "absolute inset-0 rounded-sm border border-foreground/70 bg-background/50 " +
                      (drawing ? "canvas-part-draw" : "")
                    }
                  >
                    <span className="absolute inset-0 grid place-items-center px-1 text-center font-mono text-5xs leading-tight text-foreground/80">
                      {part.value}
                    </span>
                  </div>
                ) : (
                  <div
                    className={"size-full text-foreground " + (drawing ? "canvas-part-draw" : "")}
                    style={{
                      // The mirror lives in the part's own frame, so it composes before the turn.
                      transform:
                        part.mirrored === true
                          ? `rotate(${part.rotation ?? 0}deg) scaleX(-1)`
                          : `rotate(${part.rotation ?? 0}deg)`,
                    }}
                    // Library markup, generated locally from the symbol definition.
                    dangerouslySetInnerHTML={{ __html: symbolMarkup(part.symbol) }}
                  />
                )}
                <span
                  className="pointer-events-none absolute flex flex-col whitespace-nowrap font-mono text-2xs"
                  style={labelBlockStyle(labelSide, box.width * PPM, box.height * PPM)}
                >
                  <span className="rounded-sm bg-background/85 px-0.5 text-muted-foreground/80 underline-offset-2 group-hover:text-foreground group-hover:underline">
                    {POWER_SYMBOL.test(part.symbol) ? part.value || part.ref : part.ref}
                  </span>
                  {part.value && !POWER_SYMBOL.test(part.symbol) ? (
                    <span className="rounded-sm bg-background/85 px-0.5 text-muted-foreground/60 underline-offset-2 group-hover:text-foreground group-hover:underline">
                      {part.value}
                    </span>
                  ) : null}
                </span>
                {selected && props.onResizePart ? (
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={gt("Resize {ref}", { ref: part.ref })}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      event.preventDefault();
                      const rect = sheetRef.current?.getBoundingClientRect();
                      if (!rect) return;
                      const scale = rect.width / (SHEET_WIDTH * PPM);
                      const startX = event.clientX;
                      const startY = event.clientY;
                      const startSize = partSize(part);
                      const move = (moveEvent: PointerEvent) => {
                        const dx = (moveEvent.clientX - startX) / scale / PPM;
                        const dy = (moveEvent.clientY - startY) / scale / PPM;
                        props.onResizePart?.(
                          part.ref,
                          Math.round(Math.max(2, startSize + Math.max(dx, dy)) * 2) / 2,
                        );
                      };
                      const up = () => {
                        window.removeEventListener("pointermove", move);
                        window.removeEventListener("pointerup", up);
                      };
                      window.addEventListener("pointermove", move);
                      window.addEventListener("pointerup", up);
                    }}
                    className="absolute -right-1 -bottom-1 z-20 size-2.5 cursor-nwse-resize rounded-sm border border-info bg-background"
                  />
                ) : null}
                {part.symbol === ""
                  ? part.pins.map((pin) => {
                      const offset = pinOffset(part, pin);
                      const x = (box.width / 2 + offset.x) * PPM;
                      const y = (box.height / 2 - offset.y) * PPM;
                      const facing = pinFacing(part, pin);
                      const inward =
                        facing === "left"
                          ? { left: x + 4, transform: "translateY(-50%)" }
                          : facing === "right"
                            ? { left: x - 4, transform: "translate(-100%, -50%)" }
                            : { left: x, transform: "translate(-50%, -50%)" };
                      return (
                        <span
                          key={`label-${pin.name}`}
                          className="pointer-events-none absolute z-[9] whitespace-nowrap font-mono text-5xs text-muted-foreground"
                          style={{ top: y, ...inward }}
                        >
                          {pin.name}
                        </span>
                      );
                    })
                  : null}
                {part.pins.map((pin) => {
                  const key = pinKey(part, pin);
                  const connected = (connectionCount.get(key) ?? 0) > 0;
                  const pending = props.pendingPin === key;
                  const visible = connected || pending || selected || props.pendingPin !== null;
                  return (
                    <button
                      key={pin.name}
                      type="button"
                      aria-label={gt("Pin {name} of {ref}", { name: pin.name, ref: part.ref })}
                      data-pin={key}
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={(event) => {
                        event.stopPropagation();
                        props.onPinClick?.(key);
                      }}
                      className={
                        "absolute z-10 cursor-crosshair rounded-full border transition-opacity " +
                        (pending
                          ? "border-info bg-info"
                          : connected
                            ? "border-success-foreground bg-success-foreground hover:bg-info"
                            : "border-muted-foreground/60 bg-background hover:border-info hover:bg-info/40") +
                        (visible
                          ? " opacity-100"
                          : " opacity-0 group-hover:opacity-100 focus-visible:opacity-100")
                      }
                      style={(() => {
                        const offset = pinOffset(part, pin);
                        const size = pending ? 9 : connected ? 5 : 7;
                        return {
                          left: `calc(50% + ${(offset.x / box.width) * 100}%)`,
                          top: `calc(50% - ${(offset.y / box.height) * 100}%)`,
                          transform: "translate(-50%, -50%)",
                          width: size,
                          height: size,
                        };
                      })()}
                    />
                  );
                })}
              </div>
            );
          })}

          {parts.length === 0 ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
              <p className="text-xs text-muted-foreground">{gt("Nothing on the sheet yet.")}</p>
              <p className="max-w-56 text-2xs text-muted-foreground/60">
                {gt("Drag a symbol from the Library tab to place your first part.")}
              </p>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
