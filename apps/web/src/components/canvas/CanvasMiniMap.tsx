import type { CanvasDocument, CanvasPart } from "@kilby/contracts";
import { partBoundsMm, pinPoint } from "@kilby/shared/canvasGeometry";
import { CANVAS_SHEET_BOUNDS } from "@kilby/shared/canvasLayout";

const PALETTE = {
  dark: {
    wire: "#3ecf8e",
    partFill: "#ffffff12",
    partStroke: "#ffffff44",
    frame: "#ffffff1f",
  },
  light: {
    wire: "#0f9f6e",
    partFill: "#0000000c",
    partStroke: "#00000038",
    frame: "#0000001a",
  },
} as const;

/** Lightweight schematic thumbnail without full wire routing or embedded symbol SVG trees. */
export function CanvasMiniMap(props: {
  parts: CanvasDocument["parts"];
  wires: ReadonlyArray<readonly [string, string]>;
  appearance?: "dark" | "light";
}) {
  const colors = PALETTE[props.appearance ?? "dark"];
  const partsByRef = new Map<string, CanvasPart>();
  const boxes: Array<{ ref: string; x: number; y: number; width: number; height: number }> = [];

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const part of props.parts) {
    partsByRef.set(part.ref, part);
    const b = partBoundsMm(part);
    const width = Math.max(0.8, b.right - b.left);
    const height = Math.max(0.8, b.top - b.bottom);
    boxes.push({ ref: part.ref, x: b.left, y: -b.top, width, height });
    minX = Math.min(minX, b.left);
    maxX = Math.max(maxX, b.right);
    minY = Math.min(minY, -b.top);
    maxY = Math.max(maxY, -b.bottom);
  }

  if (boxes.length === 0) {
    minX = CANVAS_SHEET_BOUNDS.minX;
    maxX = CANVAS_SHEET_BOUNDS.maxX;
    minY = -CANVAS_SHEET_BOUNDS.maxY;
    maxY = -CANVAS_SHEET_BOUNDS.minY;
  } else {
    const padX = Math.max(6, (maxX - minX) * 0.12);
    const padY = Math.max(6, (maxY - minY) * 0.12);
    minX -= padX;
    maxX += padX;
    minY -= padY;
    maxY += padY;
  }

  const pinPoints = new Map<string, { x: number; y: number }>();
  const resolvePin = (key: string) => {
    const cached = pinPoints.get(key);
    if (cached !== undefined) return cached;
    const dot = key.indexOf(".");
    if (dot <= 0) return null;
    const part = partsByRef.get(key.slice(0, dot));
    const name = key.slice(dot + 1);
    const pin = part?.pins.find((entry) => entry.name === name);
    if (!part || !pin) return null;
    const pt = pinPoint(part, pin);
    const point = { x: pt.x, y: -pt.y };
    pinPoints.set(key, point);
    return point;
  };

  let wirePath = "";
  for (const [fromKey, toKey] of props.wires) {
    const a = resolvePin(fromKey);
    const b = resolvePin(toKey);
    if (!a || !b) continue;
    wirePath += `M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }

  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const strokeWidth = Math.max(0.25, Math.min(width, height) * 0.008);

  return (
    <div aria-hidden className="pointer-events-none size-full">
      <svg
        viewBox={`${minX.toFixed(1)} ${minY.toFixed(1)} ${width.toFixed(1)} ${height.toFixed(1)}`}
        preserveAspectRatio="xMidYMid meet"
        className="block size-full"
      >
        <rect
          x={minX}
          y={minY}
          width={width}
          height={height}
          fill="none"
          stroke={colors.frame}
          strokeWidth={strokeWidth}
        />
        {wirePath !== "" ? (
          <path
            d={wirePath}
            fill="none"
            stroke={colors.wire}
            strokeWidth={strokeWidth * 1.4}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={0.75}
          />
        ) : null}
        {boxes.map((box) => (
          <rect
            key={box.ref}
            x={box.x}
            y={box.y}
            width={box.width}
            height={box.height}
            rx={strokeWidth}
            fill={colors.partFill}
            stroke={colors.partStroke}
            strokeWidth={strokeWidth}
          />
        ))}
      </svg>
    </div>
  );
}
