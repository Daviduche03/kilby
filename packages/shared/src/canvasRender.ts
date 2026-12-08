import type { CanvasDocument } from "@kilby/contracts";

import {
  canvasPartLabel,
  partBoundsMm,
  partBox,
  pinFacing,
  pinKey,
  pinOffset,
  symbolMarkup,
} from "./canvasGeometry.ts";
import {
  CANVAS_PPM,
  CANVAS_SHEET_BOUNDS,
  CANVAS_SHEET_HEIGHT,
  CANVAS_SHEET_WIDTH,
  canvasToMm,
  canvasToPx,
} from "./canvasLayout.ts";
import { buildCanvasWireGeometry, type CanvasWireGeometry } from "./canvasSchematic.ts";
import type { UniqueRouteSegment } from "./canvasRouting.ts";

const escape = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const PALETTE = {
  dark: {
    background: "#0a0a0a",
    grid: "#ffffff12",
    frame: "#ffffff2a",
    wire: "#3ecf8e",
    text: "#ededef",
    muted: "#8b8b93",
    pin: "#8b8b93",
    connected: "#3ecf8e",
  },
  light: {
    background: "#ffffff",
    grid: "#00000010",
    frame: "#00000020",
    wire: "#0f9f6e",
    text: "#1a1a1a",
    muted: "#5e5e67",
    pin: "#8b8b93",
    connected: "#0f9f6e",
  },
} as const;

export interface CanvasRenderOptions {
  readonly appearance?: "dark" | "light" | undefined;
}

/** Layout problems worth fixing before the drawing is considered finished. */
export function canvasDesignWarnings(document: CanvasDocument): string[] {
  const warnings: string[] = [];
  const sheet = CANVAS_SHEET_BOUNDS;
  const bounds = document.parts.map((part) => ({ part, box: partBoundsMm(part) }));
  for (const { part, box } of bounds) {
    if (
      box.left < sheet.minX ||
      box.right > sheet.maxX ||
      box.bottom < sheet.minY ||
      box.top > sheet.maxY
    ) {
      warnings.push(`${part.ref} extends past the sheet edge.`);
    }
  }
  for (let left = 0; left < bounds.length; left += 1) {
    for (let right = left + 1; right < bounds.length; right += 1) {
      const a = bounds[left]!;
      const b = bounds[right]!;
      if (
        a.box.left < b.box.right &&
        a.box.right > b.box.left &&
        a.box.top > b.box.bottom &&
        a.box.bottom < b.box.top
      ) {
        warnings.push(`${a.part.ref} overlaps ${b.part.ref}.`);
      }
    }
  }
  return warnings.slice(0, 8);
}

const pairKey = (left: string, right: string): string =>
  left < right ? `${left}|${right}` : `${right}|${left}`;

/** Bends live in millimetres on the document; the router works in sheet pixels. */
function wireGeometryFor(document: CanvasDocument): CanvasWireGeometry {
  const pairs = document.wires.map((wire) => [wire.from, wire.to] as const);
  const bends = new Map<string, { x: number; y: number }>();
  for (const wire of document.wires) {
    if (wire.bend !== undefined) bends.set(pairKey(wire.from, wire.to), wire.bend);
  }
  return buildCanvasWireGeometry(document.parts, pairs, {
    bendFor: (from, to) => {
      const bend = bends.get(pairKey(from, to));
      return bend === undefined ? null : { x: canvasToPx.x(bend.x), y: canvasToPx.y(bend.y) };
    },
  });
}

export interface CanvasWireReport {
  /** Rails the router drew for a ground or supply net, and the pins they join. */
  readonly buses: ReadonlyArray<{
    readonly kind: "power" | "ground";
    readonly yMm: number;
    readonly pins: ReadonlyArray<string>;
  }>;
  readonly crossings: number;
}

const isHorizontal = (segment: UniqueRouteSegment): boolean =>
  Math.abs(segment.from.y - segment.to.y) < 0.01;

/** Proper crossings only: a T-junction lands on an endpoint and is not counted. */
function countCrossings(segments: ReadonlyArray<UniqueRouteSegment>): number {
  const horizontals: Array<{ fixed: number; low: number; high: number }> = [];
  const verticals: Array<{ fixed: number; low: number; high: number }> = [];
  for (const segment of segments) {
    if (isHorizontal(segment)) {
      horizontals.push({
        fixed: segment.from.y,
        low: Math.min(segment.from.x, segment.to.x),
        high: Math.max(segment.from.x, segment.to.x),
      });
    } else {
      verticals.push({
        fixed: segment.from.x,
        low: Math.min(segment.from.y, segment.to.y),
        high: Math.max(segment.from.y, segment.to.y),
      });
    }
  }
  verticals.sort((left, right) => left.fixed - right.fixed);
  let crossings = 0;
  for (const horizontal of horizontals) {
    const minX = horizontal.low + 0.5;
    const maxX = horizontal.high - 0.5;
    let lo = 0;
    let hi = verticals.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (verticals[mid]!.fixed <= minX) lo = mid + 1;
      else hi = mid;
    }
    for (let index = lo; index < verticals.length; index += 1) {
      const vertical = verticals[index]!;
      if (vertical.fixed >= maxX) break;
      if (horizontal.fixed > vertical.low + 0.5 && horizontal.fixed < vertical.high - 0.5) {
        crossings += 1;
      }
    }
  }
  return crossings;
}

function wireReport(geometry: CanvasWireGeometry): CanvasWireReport {
  return {
    buses: geometry.buses.map((bus) => ({
      kind: bus.kind,
      yMm: Math.round(canvasToMm.y(bus.y) * 10) / 10,
      pins: bus.pins,
    })),
    crossings: countCrossings(geometry.visibleSegments),
  };
}

/**
 * A static schematic image for the agent to inspect. It uses the same layout, net tree, bus and
 * routing code as the live panel, so what the model sees is what the user sees.
 */
export function renderCanvasSvg(
  document: CanvasDocument,
  options: CanvasRenderOptions = {},
): string {
  return renderCanvasSvgFrom(document, wireGeometryFor(document), options);
}

/** The drawing plus the wire facts a model needs to judge it without reading the pixels. */
export function canvasRenderResult(
  document: CanvasDocument,
  options: CanvasRenderOptions = {},
): {
  readonly svg: string;
  readonly warnings: ReadonlyArray<string>;
  readonly report: CanvasWireReport;
} {
  const geometry = wireGeometryFor(document);
  return {
    svg: renderCanvasSvgFrom(document, geometry, options),
    warnings: canvasDesignWarnings(document),
    report: wireReport(geometry),
  };
}

function renderCanvasSvgFrom(
  document: CanvasDocument,
  geometry: CanvasWireGeometry,
  options: CanvasRenderOptions,
): string {
  const appearance = options.appearance ?? "dark";
  const colors = PALETTE[appearance];
  const pairs = document.wires.map((wire) => [wire.from, wire.to] as const);
  const connected = new Set<string>();
  for (const [from, to] of pairs) {
    connected.add(from);
    connected.add(to);
  }

  const parts = document.parts.map((part) => {
    const box = partBox(part);
    const width = box.width * CANVAS_PPM;
    const height = box.height * CANVAS_PPM;
    const centerX = canvasToPx.x(part.x);
    const centerY = canvasToPx.y(part.y);
    const rotation = part.rotation ?? 0;
    const body =
      part.symbol === ""
        ? `<rect x="${-width / 2}" y="${-height / 2}" width="${width}" height="${height}" rx="3" fill="none" stroke="${colors.text}" stroke-width="1.2" opacity="0.8" /><text x="0" y="2" text-anchor="middle" font-family="ui-monospace, monospace" font-size="8" fill="${colors.text}">${escape(part.value)}</text>`
        : `<g transform="rotate(${rotation})">${symbolMarkup(part.symbol)
            .replace(
              "<svg",
              `<svg x="${-width / 2}" y="${-height / 2}" width="${width}" height="${height}"`,
            )
            .replaceAll("currentColor", colors.text)}</g>`;
    const pins = part.pins
      .map((pin) => {
        const offset = pinOffset(part, pin);
        const x = offset.x * CANVAS_PPM;
        const y = -offset.y * CANVAS_PPM;
        const key = pinKey(part, pin);
        const isConnected = connected.has(key);
        const facing = pinFacing(part, pin);
        const label =
          part.symbol === ""
            ? `<text x="${x + (facing === "left" ? 4 : facing === "right" ? -4 : 0)}" y="${y}" text-anchor="${facing === "left" ? "start" : facing === "right" ? "end" : "middle"}" dominant-baseline="middle" font-family="ui-monospace, monospace" font-size="6" fill="${colors.muted}">${escape(pin.name)}</text>`
            : "";
        return `${label}<circle cx="${x}" cy="${y}" r="${isConnected ? 2.4 : 1.2}" fill="${isConnected ? colors.connected : colors.pin}" opacity="${isConnected ? 1 : 0.55}" />`;
      })
      .join("");
    const power =
      part.symbol.startsWith("ground_") ||
      part.symbol.startsWith("vcc_") ||
      part.symbol.startsWith("rail_") ||
      part.symbol.startsWith("bridged_ground") ||
      part.symbol.startsWith("digital_ground") ||
      part.symbol.startsWith("tilted_ground");
    const annotation =
      part.symbol === "" ? part.ref : power ? part.value || part.ref : canvasPartLabel(part);
    const lead = part.pins[0] === undefined ? "up" : pinFacing(part, part.pins[0]);
    const label =
      power && lead === "up"
        ? { x: 0, y: height / 2 + 13, anchor: "middle" }
        : power && lead === "down"
          ? { x: 0, y: -height / 2 - 7, anchor: "middle" }
          : power && lead === "left"
            ? { x: width / 2 + 7, y: 0, anchor: "start" }
            : power
              ? { x: -width / 2 - 7, y: 0, anchor: "end" }
              : { x: 0, y: -height / 2 - 6, anchor: "middle" };
    return `<g transform="translate(${centerX} ${centerY})">
      ${body}
      <text x="${label.x}" y="${label.y}" text-anchor="${label.anchor}"${label.y === 0 ? ' dominant-baseline="middle"' : ""} font-family="ui-monospace, monospace" font-size="9" fill="${colors.muted}" stroke="${colors.background}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${escape(annotation)}</text>
      ${pins}
    </g>`;
  });

  const wires = geometry.visibleSegments
    .map((segment) => {
      const bus = segment.routes.some((route) => geometry.busRouteIndices.has(route));
      return `<line x1="${segment.from.x}" y1="${segment.from.y}" x2="${segment.to.x}" y2="${segment.to.y}" stroke="${colors.wire}" stroke-width="${bus ? 2.8 : 2}" stroke-linecap="round" />`;
    })
    .join("");
  const junctions = [...geometry.junctionPoints.values()]
    .filter((junction) => junction.count > 2)
    .map(
      (junction) =>
        `<circle cx="${junction.point.x}" cy="${junction.point.y}" r="2.8" fill="${colors.wire}" />`,
    )
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CANVAS_SHEET_WIDTH * CANVAS_PPM} ${CANVAS_SHEET_HEIGHT * CANVAS_PPM}" style="display:block;width:100%;height:auto">
  <defs>
    <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="${colors.grid}" stroke-width="1" />
    </pattern>
  </defs>
  <rect width="100%" height="100%" fill="${colors.background}" />
  <rect width="100%" height="100%" fill="url(#grid)" />
  <rect x="0" y="0" width="${CANVAS_SHEET_WIDTH * CANVAS_PPM}" height="${CANVAS_SHEET_HEIGHT * CANVAS_PPM}" fill="none" stroke="${colors.frame}" stroke-width="1" />
  ${wires}
  ${junctions}
  ${parts.join("\n")}
</svg>`;
}

export function canvasRenderPage(svg: string, appearance: "dark" | "light"): string {
  const colors = PALETTE[appearance];
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:${colors.background};}svg{display:block;}</style></head><body>${svg}</body></html>`;
}
