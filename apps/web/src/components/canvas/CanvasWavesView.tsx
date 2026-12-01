import { useGT } from "gt-react";
import { useState } from "react";

import type { DesignPart } from "./sampleCircuit";
import { findSupplyCandidate, hasSimulationSource } from "./simulation/netlist";
import type { SimWires } from "./simulation/simOverlay.logic";
import { useTransientSimulation } from "./simulation/useLiveSimulation";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";

const COLOR = "#3ecf8e";
const PLOT_WIDTH = 330;
const PLOT_HEIGHT = 130;
const PLOT_PAD = 6;
const MAX_PLOT_POINTS = 200;
const SUPPLY_STORAGE_KEY = "kilby.sim.supply";
const SUPPLY_OPTIONS = [
  { value: "3.3", label: "3.3 V" },
  { value: "5", label: "5 V" },
  { value: "9", label: "9 V" },
  { value: "12", label: "12 V" },
  { value: "none", label: "Off" },
] as const;

function readStoredSupply(): number | null {
  if (typeof window === "undefined") return 5;
  try {
    const raw = window.localStorage.getItem(SUPPLY_STORAGE_KEY);
    if (raw === null) return 5;
    if (raw === "none") return null;
    const voltage = Number(raw);
    return Number.isFinite(voltage) && voltage > 0 ? voltage : 5;
  } catch {
    return 5;
  }
}

export function CanvasWavesView({
  parts,
  wires,
}: {
  parts: readonly DesignPart[];
  wires: SimWires;
}) {
  const gt = useGT();
  const [supplyVoltage, setSupplyVoltage] = useState<number | null>(readStoredSupply);
  const supplyAvailable = findSupplyCandidate(parts) !== null && !hasSimulationSource(parts);
  const live = useTransientSimulation(parts, wires, true, supplyAvailable ? supplyVoltage : null);
  const changeSupply = (value: string | null) => {
    const next = value === null || value === "none" ? null : Number(value);
    setSupplyVoltage(next);
    try {
      window.localStorage.setItem(SUPPLY_STORAGE_KEY, next === null ? "none" : String(next));
    } catch {
      // A blocked storage write must not change the chosen supply.
    }
  };
  const transient = live.result;
  const traces = transient?.traces ?? [];
  const warnings = transient?.warnings ?? [];
  const error = live.error;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 pt-2 pr-20">
        <Chip>
          {live.running
            ? gt("solving…")
            : traces.length > 0
              ? gt("transient · live")
              : gt("no data")}
        </Chip>
        {transient && transient.time.length > 1 ? (
          <Chip>{gt("0 → {stop}", { stop: formatTime(transient.time.at(-1) ?? 0) })}</Chip>
        ) : null}
        {traces.length > 0 ? (
          <Chip>
            {gt("{count} traces", {
              count: String(traces.length),
            })}
          </Chip>
        ) : null}
        {supplyAvailable ? (
          <span className="flex items-center gap-1 text-2xs text-muted-foreground">
            {gt("Supply")}
            <Select
              value={supplyVoltage === null ? "none" : String(supplyVoltage)}
              onValueChange={changeSupply}
              items={SUPPLY_OPTIONS.map((option) => ({
                value: option.value,
                label: option.label,
              }))}
            >
              <SelectTrigger size="sm" className="h-6" aria-label={gt("Simulation supply voltage")}>
                <SelectValue />
              </SelectTrigger>
              <SelectPopup>
                {SUPPLY_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </span>
        ) : null}
        <div className="grow" />
        {warnings.length > 0 ? (
          <Chip className="text-warning">
            {gt("{count} warnings", { count: String(warnings.length) })}
          </Chip>
        ) : null}
      </div>

      {traces.length > 0 ? (
        <div className="grid min-h-0 flex-1 auto-rows-fr gap-2 overflow-auto p-3 @[680px]/canvas:grid-cols-2">
          {traces.map((trace) => (
            <WavePanel
              key={trace.label}
              label={trace.label}
              unit={trace.unit}
              values={trace.values}
            />
          ))}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
          <div className="max-w-sm text-center">
            <p className="text-xs font-medium text-foreground">
              {live.running ? gt("Solving the transient…") : gt("Nothing to plot yet")}
            </p>
            <p className="mt-1 text-2xs leading-relaxed text-muted-foreground">
              {gt(
                "A transient needs a ground and a source. Capacitors and inductors start empty, so their charge and current show up as curves.",
              )}
            </p>
            {error !== null ? (
              <p className="mt-2 text-2xs leading-relaxed text-destructive-foreground">{error}</p>
            ) : null}
          </div>
        </div>
      )}

      {warnings.length > 0 ? (
        <div className="max-h-24 shrink-0 overflow-auto border-t border-border px-3 py-2">
          <ul className="space-y-0.5 text-2xs text-muted-foreground/70">
            {warnings.slice(0, 6).map((warning) => (
              <li key={warning} className="truncate">
                {warning}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function WavePanel({
  label,
  unit,
  values,
}: {
  label: string;
  unit: "V" | "A";
  values: readonly number[];
}) {
  const range = valueRange(values);
  const last = lastFinite(values);
  return (
    <div className="flex min-h-40 flex-col rounded-lg border border-border bg-card/40 p-2.5">
      <span className="shrink-0 text-2xs text-muted-foreground">{label}</span>
      <div className="mt-0.5 flex shrink-0 items-baseline gap-2">
        <span className="font-mono text-sm font-medium tabular-nums text-foreground">
          {formatValue(last, unit)}
        </span>
        <span className="truncate text-2xs text-muted-foreground/70">
          {formatValue(range.min, unit)} → {formatValue(range.max, unit)}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${PLOT_WIDTH} ${PLOT_HEIGHT}`}
        preserveAspectRatio="none"
        className="mt-1 min-h-0 w-full flex-1"
      >
        <path
          d={`M0 ${PLOT_HEIGHT / 2} H${PLOT_WIDTH}`}
          className="stroke-border/60"
          strokeWidth="1"
          strokeDasharray="2 4"
        />
        <path
          d={toPath(values)}
          fill="none"
          stroke={COLOR}
          strokeWidth="1.8"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

function valueRange(values: readonly number[]): { min: number; max: number } {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const value of values) {
    if (!Number.isFinite(value)) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  return Number.isFinite(min) ? { min, max } : { min: 0, max: 0 };
}

function lastFinite(values: readonly number[]): number {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    const value = values[index];
    if (value !== undefined && Number.isFinite(value)) return value;
  }
  return 0;
}

/** The plot is a picture of the samples, so thin dense runs before building the path. */
function toPath(values: readonly number[]): string {
  const points = values.filter((value) => Number.isFinite(value));
  if (points.length < 2) return "";
  const stride = Math.max(1, Math.ceil(points.length / MAX_PLOT_POINTS));
  const sampled = points.filter((_, index) => index % stride === 0 || index === points.length - 1);
  const { min, max } = valueRange(sampled);
  const span = max - min || 1;
  const innerHeight = PLOT_HEIGHT - PLOT_PAD * 2;

  return sampled
    .map((value, index) => {
      const x = PLOT_PAD + (index / (sampled.length - 1)) * (PLOT_WIDTH - PLOT_PAD * 2);
      const y = PLOT_HEIGHT - PLOT_PAD - ((value - min) / span) * innerHeight;
      return `${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(" ");
}

function formatValue(value: number, unit: "V" | "A"): string {
  if (!Number.isFinite(value)) return "n/a";
  const abs = Math.abs(value);
  if (abs < 1e-3) return `${(value * 1e6).toFixed(1)} µ${unit}`;
  if (abs < 1) return `${(value * 1e3).toFixed(1)} m${unit}`;
  return `${value.toFixed(2)} ${unit}`;
}

function formatTime(seconds: number): string {
  const abs = Math.abs(seconds);
  if (abs < 1e-6) return `${(seconds * 1e9).toFixed(0)} ns`;
  if (abs < 1e-3) return `${(seconds * 1e6).toFixed(1)} µs`;
  return `${(seconds * 1e3).toFixed(1)} ms`;
}

function Chip(props: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={
        "inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-2xs text-muted-foreground " +
        (props.className ?? "")
      }
    >
      {props.children}
    </span>
  );
}
