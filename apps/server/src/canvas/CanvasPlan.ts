import type {
  CanvasConnection,
  CanvasDocument,
  CanvasPart,
  CanvasPin,
  CanvasRotation,
} from "@t3tools/contracts";
import {
  canvasPartLabel,
  partBoundsMm,
  partBox,
  pinFacing,
  pinPoint,
  type CanvasPoint,
} from "@t3tools/shared/canvasGeometry";
import { CANVAS_PPM, canvasToMm, canvasToPx } from "@t3tools/shared/canvasLayout";
import {
  CANVAS_DEFAULT_BOX_MM,
  CANVAS_SYMBOL_SCALE,
  autoPlaceCanvasPoint,
  clampCanvasX,
  clampCanvasY,
  separateCanvasParts,
} from "@t3tools/shared/canvasModel";
import { routeWire, simplifyRoute, type RoutePoint } from "@t3tools/shared/canvasRouting";
import {
  boxPins,
  isKnownSymbol,
  nextDesignator,
  symbolMeta,
  symbolPins,
} from "@t3tools/shared/canvasSymbols";

import { canvasNets } from "./CanvasRead.ts";

export interface CanvasPlanComponent {
  readonly symbol?: string | undefined;
  readonly ref?: string | undefined;
  readonly value?: string | undefined;
  readonly x?: number | undefined;
  readonly y?: number | undefined;
  readonly rotation?: CanvasRotation | undefined;
  readonly sizeMm?: number | undefined;
  readonly pins?: ReadonlyArray<string> | undefined;
}

export interface CanvasPlanInput {
  readonly components: ReadonlyArray<CanvasPlanComponent>;
  readonly connections: ReadonlyArray<CanvasConnection>;
}

export interface CanvasPlanWire {
  readonly from: string;
  readonly to: string;
  readonly segments: ReadonlyArray<{ x1: number; y1: number; x2: number; y2: number }>;
}

export interface CanvasPlanLabel {
  readonly ref: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly widthMm: number;
  readonly heightMm: number;
}

export interface CanvasPlan {
  readonly wires: ReadonlyArray<CanvasPlanWire>;
  readonly labels: ReadonlyArray<CanvasPlanLabel>;
  readonly collisions: ReadonlyArray<{ readonly a: string; readonly b: string }>;
  readonly crossings: ReadonlyArray<{
    readonly wireA: string;
    readonly wireB: string;
    readonly x: number;
    readonly y: number;
  }>;
  readonly junctions: ReadonlyArray<{
    readonly x: number;
    readonly y: number;
    readonly pins: ReadonlyArray<string>;
  }>;
  readonly warnings: ReadonlyArray<string>;
}

/** Label metrics mirror the renderer's 9 px monospace text at 5 px/mm. */
const LABEL_FONT_MM = 1.8;
const LABEL_HEIGHT_MM = 2.5;
const LABEL_CHAR_MM = 0.55 * LABEL_FONT_MM;
const LABEL_GAP_MM = 1.2;
const POWER_LABEL_GAP_MM = 1.4;
const STUB_MM = 1.2;

const round = (value: number): number => {
  const rounded = Math.round(value * 100) / 100;
  return rounded === 0 ? 0 : rounded;
};

const uniqueAnnotationRef = (base: string, taken: ReadonlySet<string>): string => {
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base}${index}`)) index += 1;
  return `${base}${index}`;
};

const hasPin = (parts: ReadonlyArray<CanvasPart>, key: string): boolean => {
  const dot = key.indexOf(".");
  if (dot <= 0) return false;
  const part = parts.find((entry) => entry.ref === key.slice(0, dot));
  return part?.pins.some((pin) => pin.name === key.slice(dot + 1)) === true;
};

const powerSymbol = (part: CanvasPart): boolean => {
  const prefix = symbolMeta(part.symbol).prefix;
  return prefix === "GND" || prefix === "VCC" || prefix === "PWR";
};

/**
 * Places proposed parts and wires on a copy of the design so a plan can read the result without
 * the sheet ever changing. It mirrors `CanvasService.add` and `.connect` where they are visible.
 */
function virtualDocument(
  document: CanvasDocument,
  input: CanvasPlanInput,
  warnings: string[],
): CanvasDocument {
  const added: CanvasPart[] = [];
  const pinned = new Set<string>();
  const taken = new Set(document.parts.map((part) => part.ref));

  for (const entry of input.components) {
    const symbol = entry.symbol?.trim() ?? "";
    if (symbol !== "" && !isKnownSymbol(symbol)) {
      warnings.push(`Unknown symbol ${symbol}; that part was left out of the plan.`);
      continue;
    }
    const meta = symbolMeta(symbol);
    const ref =
      entry.ref?.trim() ||
      (meta.isAnnotation ? uniqueAnnotationRef(meta.prefix, taken) : nextDesignator(symbol, taken));
    if (taken.has(ref)) {
      warnings.push(`A part named ${ref} is already on the sheet; that part was left out.`);
      continue;
    }
    taken.add(ref);

    const explicit = entry.x !== undefined && entry.y !== undefined;
    if (explicit) pinned.add(ref);
    const position = explicit
      ? { x: clampCanvasX(entry.x!), y: clampCanvasY(entry.y!) }
      : autoPlaceCanvasPoint(document.parts.length + added.length);
    const pins =
      symbol === ""
        ? boxPins(
            entry.pins ?? ["1", "2"],
            (entry.sizeMm ?? CANVAS_DEFAULT_BOX_MM) * CANVAS_SYMBOL_SCALE,
          )
        : symbolPins(symbol);
    if (pins.length === 0) {
      warnings.push(`${ref} (${symbol}) has no pins, so no wire can reach it.`);
    }
    added.push({
      ref,
      value: entry.value ?? meta.value,
      symbol,
      x: position.x,
      y: position.y,
      ...(entry.rotation === undefined ? {} : { rotation: entry.rotation }),
      ...(entry.sizeMm === undefined ? {} : { sizeMm: entry.sizeMm }),
      pins,
    });
  }

  for (const part of document.parts) {
    if (part.symbol !== "" && !isKnownSymbol(part.symbol)) {
      warnings.push(`${part.ref} uses unknown symbol ${part.symbol}.`);
    }
    if (part.pins.length === 0) warnings.push(`${part.ref} has no pins, so no wire can reach it.`);
  }

  const parts = separateCanvasParts([...document.parts, ...added], {
    movable: new Set(added.map((part) => part.ref)),
    pinned,
    spread: false,
  });

  const wires = [...document.wires];
  for (const connection of input.connections) {
    const from = connection.from.trim();
    const to = connection.to.trim();
    if (!hasPin(parts, from) || !hasPin(parts, to)) {
      const missing = !hasPin(parts, from) ? from : to;
      warnings.push(`Cannot wire ${from} to ${to}: ${missing} is not a pin on the sheet.`);
      continue;
    }
    if (from === to) continue;
    const existing = wires.findIndex(
      (wire) => (wire.from === from && wire.to === to) || (wire.from === to && wire.to === from),
    );
    const bend =
      connection.bend === undefined
        ? undefined
        : { x: clampCanvasX(connection.bend.x), y: clampCanvasY(connection.bend.y) };
    if (existing !== -1) {
      if (bend !== undefined) {
        const current = wires[existing]!;
        if (current.bend?.x !== bend.x || current.bend?.y !== bend.y) {
          wires[existing] = { ...current, bend };
        }
      }
      continue;
    }
    wires.push({ from, to, ...(bend === undefined ? {} : { bend }) });
  }

  return { revision: document.revision, parts, wires };
}

const toPx = (point: CanvasPoint): RoutePoint => ({
  x: canvasToPx.x(point.x),
  y: canvasToPx.y(point.y),
});

const segmentsOf = (points: ReadonlyArray<RoutePoint>) =>
  points.flatMap((point, index) => {
    const previous = points[index - 1];
    if (previous === undefined) return [];
    if (Math.abs(previous.x - point.x) < 0.01 && Math.abs(previous.y - point.y) < 0.01) return [];
    return [{ from: previous, to: point }];
  });

const horizontal = (segment: { from: RoutePoint; to: RoutePoint }): boolean =>
  Math.abs(segment.from.y - segment.to.y) < 0.01;

const wireName = (from: string, to: string): string => `${from} -> ${to}`;

function labelFor(part: CanvasPart): CanvasPlanLabel {
  const text = part.symbol === "" ? part.ref : canvasPartLabel(part);
  const widthMm = Math.max(1, text.length * LABEL_CHAR_MM);
  const box = partBox(part);
  const half = LABEL_HEIGHT_MM / 2;
  const power = powerSymbol(part);
  const lead = part.pins[0] === undefined ? "up" : pinFacing(part, part.pins[0]);
  let x = part.x;
  let y = part.y + box.height / 2 + LABEL_GAP_MM + half;
  if (power && lead === "up") {
    y = part.y - box.height / 2 - POWER_LABEL_GAP_MM + half;
  } else if (power && lead === "down") {
    y = part.y + box.height / 2 + POWER_LABEL_GAP_MM + half;
  } else if (power && lead === "left") {
    x = part.x + box.width / 2 + POWER_LABEL_GAP_MM + widthMm / 2;
  } else if (power) {
    x = part.x - box.width / 2 - POWER_LABEL_GAP_MM - widthMm / 2;
  }
  return {
    ref: part.ref,
    text,
    x: round(x),
    y: round(y),
    widthMm: round(widthMm),
    heightMm: LABEL_HEIGHT_MM,
  };
}

const overlaps = (
  a: CanvasPlanLabel,
  b: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
  },
): boolean =>
  a.x - a.widthMm / 2 < b.right &&
  a.x + a.widthMm / 2 > b.left &&
  a.y + a.heightMm / 2 > b.bottom &&
  a.y - a.heightMm / 2 < b.top;

/** A dry run of the layout and router, in millimetres, without touching the stored sheet. */
export function planCanvas(document: CanvasDocument, input: CanvasPlanInput): CanvasPlan {
  const warnings: string[] = [];
  const virtual = virtualDocument(document, input, warnings);

  const pinAt = new Map<string, { point: CanvasPoint; facing: CanvasPin["facing"] }>();
  for (const part of virtual.parts) {
    for (const pin of part.pins) {
      pinAt.set(`${part.ref}.${pin.name}`, {
        point: pinPoint(part, pin),
        facing: pinFacing(part, pin),
      });
    }
  }

  const obstacles = virtual.parts.map((part) => {
    const bounds = partBoundsMm(part);
    return {
      ref: part.ref,
      left: canvasToPx.x(bounds.left),
      right: canvasToPx.x(bounds.right),
      top: canvasToPx.y(bounds.top),
      bottom: canvasToPx.y(bounds.bottom),
    };
  });

  const netNames = new Map<string, string>();
  for (const net of canvasNets(virtual)) {
    for (const pin of net.pins) netNames.set(pin, net.name);
  }

  const routes: RoutePoint[][] = [];
  const routeNetIds: string[] = [];
  const wires: CanvasPlanWire[] = [];

  for (const wire of virtual.wires) {
    const from = pinAt.get(wire.from);
    const to = pinAt.get(wire.to);
    if (from === undefined || to === undefined) {
      warnings.push(`Cannot route ${wire.from} to ${wire.to}: one of its pins is missing.`);
      continue;
    }
    const start = toPx(from.point);
    const end = toPx(to.point);
    const netId = netNames.get(wire.from) ?? wire.from;
    const manual =
      wire.bend === undefined
        ? null
        : [
            start,
            { x: canvasToPx.x(wire.bend.x), y: start.y },
            toPx(wire.bend),
            { x: end.x, y: canvasToPx.y(wire.bend.y) },
            end,
          ];
    const points = simplifyRoute(
      manual ??
        routeWire({
          from: { ...start, facing: from.facing },
          fromRef: wire.from.slice(0, wire.from.indexOf(".")),
          to: { ...end, facing: to.facing },
          toRef: wire.to.slice(0, wire.to.indexOf(".")),
          obstacles,
          existing: routes,
          existingNetIds: routeNetIds,
          netId,
          stub: STUB_MM * CANVAS_PPM,
        }),
    );
    routes.push(points);
    routeNetIds.push(netId);
    wires.push({
      from: wire.from,
      to: wire.to,
      segments: segmentsOf(points).map((segment) => ({
        x1: round(canvasToMm.x(segment.from.x)),
        y1: round(canvasToMm.y(segment.from.y)),
        x2: round(canvasToMm.x(segment.to.x)),
        y2: round(canvasToMm.y(segment.to.y)),
      })),
    });
  }

  const crossings: Array<{ wireA: string; wireB: string; x: number; y: number }> = [];
  const seenCrossings = new Set<string>();
  const atEndpoint = (
    point: { x: number; y: number },
    segment: { from: RoutePoint; to: RoutePoint },
  ) =>
    (Math.abs(point.x - segment.from.x) < 0.5 && Math.abs(point.y - segment.from.y) < 0.5) ||
    (Math.abs(point.x - segment.to.x) < 0.5 && Math.abs(point.y - segment.to.y) < 0.5);
  for (let left = 0; left < routes.length; left += 1) {
    for (let right = left + 1; right < routes.length; right += 1) {
      if (routeNetIds[left] === routeNetIds[right]) continue;
      for (const a of segmentsOf(routes[left]!)) {
        for (const b of segmentsOf(routes[right]!)) {
          if (horizontal(a) === horizontal(b)) continue;
          const h = horizontal(a) ? a : b;
          const v = horizontal(a) ? b : a;
          const point = { x: v.from.x, y: h.from.y };
          const insideX =
            point.x >= Math.min(h.from.x, h.to.x) - 0.5 &&
            point.x <= Math.max(h.from.x, h.to.x) + 0.5;
          const insideY =
            point.y >= Math.min(v.from.y, v.to.y) - 0.5 &&
            point.y <= Math.max(v.from.y, v.to.y) + 0.5;
          if (!insideX || !insideY) continue;
          // Both wires meeting at the same vertex is a branch, not a crossing.
          if (atEndpoint(point, h) && atEndpoint(point, v)) continue;
          const xMm = round(canvasToMm.x(point.x));
          const yMm = round(canvasToMm.y(point.y));
          const key = `${left},${right},${xMm},${yMm}`;
          if (seenCrossings.has(key)) continue;
          seenCrossings.add(key);
          crossings.push({
            wireA: wireName(wires[left]!.from, wires[left]!.to),
            wireB: wireName(wires[right]!.from, wires[right]!.to),
            x: xMm,
            y: yMm,
          });
        }
      }
    }
  }

  const junctions = new Map<string, { point: RoutePoint; ends: number; pins: Set<string> }>();
  for (let index = 0; index < routes.length; index += 1) {
    const route = routes[index]!;
    if (route.length === 0) continue;
    const ends: Array<[RoutePoint, string]> = [
      [route[0]!, wires[index]!.from],
      [route[route.length - 1]!, wires[index]!.to],
    ];
    for (const [point, pin] of ends) {
      const key = `${Math.round(point.x * 10) / 10},${Math.round(point.y * 10) / 10}`;
      const entry = junctions.get(key);
      if (entry === undefined) {
        junctions.set(key, { point, ends: 1, pins: new Set([pin]) });
      } else {
        entry.ends += 1;
        entry.pins.add(pin);
      }
    }
  }

  const labels = virtual.parts.map(labelFor);
  const bounds = new Map(virtual.parts.map((part) => [part.ref, partBoundsMm(part)] as const));
  const collisions: Array<{ a: string; b: string }> = [];
  const seenCollisions = new Set<string>();
  const addCollision = (a: string, b: string) => {
    const [first, second] = a < b ? [a, b] : [b, a];
    const key = `${first}|${second}`;
    if (seenCollisions.has(key)) return;
    seenCollisions.add(key);
    collisions.push({ a: first, b: second });
  };
  for (const label of labels) {
    for (const [ref, box] of bounds) {
      if (ref === label.ref) continue;
      if (overlaps(label, box)) addCollision(`label:${label.ref}`, ref);
    }
  }
  for (let left = 0; left < labels.length; left += 1) {
    for (let right = left + 1; right < labels.length; right += 1) {
      const a = labels[left]!;
      const b = labels[right]!;
      if (
        a.x - a.widthMm / 2 < b.x + b.widthMm / 2 &&
        a.x + a.widthMm / 2 > b.x - b.widthMm / 2 &&
        a.y + a.heightMm / 2 > b.y - b.heightMm / 2 &&
        a.y - a.heightMm / 2 < b.y + b.heightMm / 2
      ) {
        addCollision(`label:${a.ref}`, `label:${b.ref}`);
      }
    }
  }

  return {
    wires,
    labels,
    collisions,
    crossings,
    junctions: [...junctions.values()]
      .filter((entry) => entry.ends >= 3)
      .map((entry) => ({
        x: round(canvasToMm.x(entry.point.x)),
        y: round(canvasToMm.y(entry.point.y)),
        pins: [...entry.pins].sort((left, right) => left.localeCompare(right)),
      })),
    warnings,
  };
}
