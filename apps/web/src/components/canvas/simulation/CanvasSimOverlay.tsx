import { useId, useSyncExternalStore } from "react";

import type { RoutePoint } from "@kilby/shared/canvasRouting";
import { buildCanvasWireGeometry, type CanvasWireGeometry } from "@kilby/shared/canvasSchematic";

import { useMediaQuery } from "~/hooks/useMediaQuery";
import type { DesignPart } from "../sampleCircuit";
import type { OperatingPoint } from "./engine";
import { flowsForWires, tagsForNodes, type SimWires } from "./simOverlay.logic";

export interface CanvasSimOverlayProps {
  readonly parts: readonly DesignPart[];
  readonly wires: SimWires;
  readonly result: OperatingPoint | null;
  readonly geometry?: CanvasWireGeometry;
  /** Pixels per millimetre on the fixed sheet. */
  readonly ppm: number;
  readonly toPx: {
    readonly x: (mm: number) => number;
    readonly y: (mm: number) => number;
  };
}

interface FlowRoute {
  readonly routeIndex: number;
  readonly points: ReadonlyArray<RoutePoint>;
  readonly amps: number;
  readonly dots: number;
}

const MAX_DOTS = 60;
const FAST_PERIOD_S = 0.9;
const SLOW_PERIOD_S = 4;

function subscribeVisibility(onChange: () => void): () => void {
  if (typeof document === "undefined") return () => {};
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

function documentVisible(): boolean {
  return typeof document === "undefined" || document.visibilityState === "visible";
}

function pathData(points: ReadonlyArray<RoutePoint>): string {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(" ");
}

function pointAlong(
  points: ReadonlyArray<RoutePoint>,
  fraction: number,
): { readonly x: number; readonly y: number } | null {
  const first = points[0];
  if (first === undefined) return null;
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const point = points[index]!;
    total += Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y);
  }
  if (total === 0) return { x: first.x, y: first.y };

  let remaining = Math.min(1, Math.max(0, fraction)) * total;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]!;
    const point = points[index]!;
    const length = Math.abs(point.x - previous.x) + Math.abs(point.y - previous.y);
    if (remaining <= length) {
      const t = length === 0 ? 0 : remaining / length;
      return {
        x: previous.x + (point.x - previous.x) * t,
        y: previous.y + (point.y - previous.y) * t,
      };
    }
    remaining -= length;
  }
  const last = points[points.length - 1]!;
  return { x: last.x, y: last.y };
}

/** 1 mA travels in 0.9 s, 1 µA in 4 s; the caps keep either extreme from looking frozen. */
function periodSeconds(amps: number): number {
  const t = Math.min(1, Math.max(0, (Math.log10(Math.abs(amps)) + 6) / 3));
  return SLOW_PERIOD_S - (SLOW_PERIOD_S - FAST_PERIOD_S) * t;
}

function formatVolts(volts: number): string {
  const magnitude = Math.abs(volts);
  const digits = magnitude >= 10 ? 1 : magnitude >= 1 ? 2 : 3;
  const text = volts.toFixed(digits).replace(/\.?0+$/, "");
  return `${text === "-0" ? "0" : text} V`;
}

function tagTone(volts: number): string {
  const magnitude = Math.abs(volts);
  if (magnitude < 0.05) return "border-border/60 bg-background/80 text-muted-foreground/80";
  if (magnitude < 1) return "border-info/40 bg-background/85 text-info";
  return "border-success/40 bg-background/85 text-success-foreground";
}

/**
 * Resolves the flow on one painted route. A route that is an original wire uses that wire's sign;
 * a routed or bus segment takes the strongest flow among the wires it stands in for.
 */
function routeAmps(
  wire: CanvasWireGeometry["wires"][number],
  wires: SimWires,
  flowByWire: ReadonlyMap<number, number>,
): number | null {
  let direct: number | undefined;
  for (const index of wire.sources) {
    const pair = wires[index];
    if (pair === undefined) continue;
    if (
      (pair[0] === wire.fromKey && pair[1] === wire.toKey) ||
      (pair[0] === wire.toKey && pair[1] === wire.fromKey)
    ) {
      direct = index;
      break;
    }
  }
  if (direct !== undefined) {
    const amps = flowByWire.get(direct);
    if (amps !== undefined) return wires[direct]![0] === wire.fromKey ? amps : -amps;
  }

  let strongest: number | null = null;
  for (const index of wire.sources) {
    const amps = flowByWire.get(index);
    if (amps === undefined) continue;
    if (strongest === null || Math.abs(amps) > Math.abs(strongest)) strongest = amps;
  }
  return strongest;
}

/** Pairs the painted routes with a signed current, strongest wires first, capped at MAX_DOTS. */
function planFlowRoutes(
  parts: readonly DesignPart[],
  wires: SimWires,
  result: OperatingPoint,
  sharedGeometry?: CanvasWireGeometry,
): FlowRoute[] {
  const flows = flowsForWires(parts, wires, result.elementCurrents);
  if (flows.length === 0) return [];
  const flowByWire = new Map(flows.map((flow) => [flow.wireIndex, flow.amps]));
  const maxAmps = Math.max(...flows.map((flow) => Math.abs(flow.amps)));
  const geometry = sharedGeometry ?? buildCanvasWireGeometry(parts, wires);

  const candidates: FlowRoute[] = [];
  geometry.routes.forEach((points, routeIndex) => {
    if (points.length < 2) return;
    const wire = geometry.wires[routeIndex];
    if (wire === undefined) return;
    const amps = routeAmps(wire, wires, flowByWire);
    if (amps === null || !Number.isFinite(amps) || amps === 0) return;
    const dots = 2 + Math.round(2 * Math.min(1, Math.abs(amps) / maxAmps));
    candidates.push({ routeIndex, points, amps, dots });
  });
  candidates.sort((left, right) => Math.abs(right.amps) - Math.abs(left.amps));

  let budget = MAX_DOTS;
  const planned: FlowRoute[] = [];
  for (const candidate of candidates) {
    if (budget <= 0) break;
    const dots = Math.min(candidate.dots, budget);
    planned.push({ ...candidate, dots });
    budget -= dots;
  }
  return planned;
}

/** Voltage tags at node midpoints and current dots travelling along the painted wires. */
export function CanvasSimOverlay(props: CanvasSimOverlayProps) {
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const visible = useSyncExternalStore(subscribeVisibility, documentVisible, () => true);
  const uid = useId().replaceAll(/[^a-zA-Z0-9_-]/g, "");

  const tags =
    props.result === null ? [] : tagsForNodes(props.parts, props.wires, props.result.nodeVoltages);
  const flowRoutes =
    props.result === null
      ? []
      : planFlowRoutes(props.parts, props.wires, props.result, props.geometry);

  if (props.result === null) return null;

  const animated = visible && !reducedMotion;
  const alternating = props.parts.some((part) => /square_wave|ac_source/i.test(part.symbol));
  const radius = Math.max(1.4, props.ppm * 0.42);

  return (
    <div className="pointer-events-none absolute inset-0 z-[5]" aria-hidden>
      {flowRoutes.length > 0 ? (
        <svg className="pointer-events-none absolute inset-0 size-full overflow-visible">
          {animated ? (
            <defs>
              {flowRoutes.map((route) => (
                <path
                  key={`path-${route.routeIndex}`}
                  id={`sim-wire-${uid}-${route.routeIndex}`}
                  d={pathData(route.points)}
                />
              ))}
            </defs>
          ) : null}
          {flowRoutes.map((route) => {
            const period = periodSeconds(route.amps);
            const cycle = alternating ? period * 2 : period;
            return Array.from({ length: route.dots }, (_, dotIndex) => {
              const fraction = (dotIndex + 0.5) / route.dots;
              const key = `${route.routeIndex}-${dotIndex}`;
              if (!animated) {
                const point = pointAlong(route.points, fraction);
                if (point === null) return null;
                return (
                  <circle
                    key={key}
                    cx={point.x}
                    cy={point.y}
                    r={radius}
                    fill="var(--color-success-foreground)"
                    opacity={0.85}
                  />
                );
              }
              return (
                <circle key={key} r={radius} fill="var(--color-success-foreground)" opacity={0.9}>
                  <animateMotion
                    dur={`${cycle.toFixed(2)}s`}
                    begin={`${(-fraction * cycle).toFixed(2)}s`}
                    repeatCount="indefinite"
                    calcMode="linear"
                    {...(alternating ? { keyPoints: "0;1;0", keyTimes: "0;0.5;1" } : {})}
                  >
                    <mpath href={`#sim-wire-${uid}-${route.routeIndex}`} />
                  </animateMotion>
                </circle>
              );
            });
          })}
        </svg>
      ) : null}

      {tags.map((tag) => (
        <span
          key={`${tag.net}-${tag.x.toFixed(2)}-${tag.y.toFixed(2)}`}
          className={`absolute rounded-sm border px-1 py-px font-mono text-5xs leading-none tabular-nums ${tagTone(tag.volts)}`}
          style={{
            left: props.toPx.x(tag.x),
            top: props.toPx.y(tag.y),
            transform: "translate(-50%, -50%)",
          }}
        >
          {formatVolts(tag.volts)}
        </span>
      ))}
    </div>
  );
}
