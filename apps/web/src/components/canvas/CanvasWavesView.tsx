// oxlint-disable t3code/no-untranslated-copy -- axis values and units on a plot are drawing labels, not UI copy.
import { useGT } from "gt-react";

const OK = "#3ecf8e";
const INFO = "#5ccfe6";
const PHASE = "#c4b5fd";
const CROSS = "#f0a35e";

export function CanvasWavesView() {
  const gt = useGT();
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 pt-2">
        <Chip>{gt("run #12 · 41s")}</Chip>
        <Chip>{gt("vs #11")}</Chip>
        <div className="grow" />
        <Chip className="hidden @[560px]/canvas:inline-flex">
          {gt("probes: VOUT · IL · EFF · LOOP")}
        </Chip>
      </div>

      <div className="grid min-h-0 flex-1 auto-rows-fr gap-2 overflow-auto p-3 @[680px]/canvas:grid-cols-2">
        <WavePanel title={gt("Output ripple · VOUT")} value="18.2 mV" unit={gt("pp · limit 30")}>
          <path d="M0 100 H330" className="stroke-border" strokeWidth="1" />
          <path
            d="M0 25 H330 M0 62 H330"
            className="stroke-border/60"
            strokeWidth="1"
            strokeDasharray="2 4"
          />
          <path
            d="M0 74 q16 -6 32 0 t32 0 t32 0 t32 0 t32 0 t32 0 t32 0 t32 0 t32 0 t32 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeDasharray="3 3"
            opacity=".3"
          />
          <path
            d="M0 62 q16 -5 32 0 t32 0 t32 0 t32 0 t32 0 t32 0 t32 0 t32 0 t32 0 t32 0"
            fill="none"
            stroke={OK}
            strokeWidth="1.8"
          />
          <text x="0" y="118" fontSize="9" className="fill-muted-foreground">
            0 µs
          </text>
          <text x="296" y="118" fontSize="9" className="fill-muted-foreground">
            20
          </text>
          <text x="2" y="30" fontSize="9" className="fill-muted-foreground">
            1.81
          </text>
          <text x="2" y="105" fontSize="9" className="fill-muted-foreground">
            1.79
          </text>
        </WavePanel>

        <WavePanel title={gt("Inductor current · IL")} value="2.04 A" unit={gt("avg · 0.7 App")}>
          <path d="M0 100 H330" className="stroke-border" strokeWidth="1" />
          <path
            d="M0 25 H330 M0 62 H330"
            className="stroke-border/60"
            strokeWidth="1"
            strokeDasharray="2 4"
          />
          <path
            d="M0 62 H330"
            className="stroke-muted-foreground/40"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <path
            d="M0 58 l33 16 l33 -16 l33 16 l33 -16 l33 16 l33 -16 l33 16 l33 -16 l33 16"
            fill="none"
            stroke={INFO}
            strokeWidth="1.8"
          />
          <text x="0" y="118" fontSize="9" className="fill-muted-foreground">
            0 µs
          </text>
          <text x="296" y="118" fontSize="9" className="fill-muted-foreground">
            20
          </text>
          <text x="2" y="30" fontSize="9" className="fill-muted-foreground">
            2.4
          </text>
          <text x="2" y="105" fontSize="9" className="fill-muted-foreground">
            1.7
          </text>
        </WavePanel>

        <WavePanel title={gt("Efficiency vs load")} value="91.2 %" unit={gt("@ 1 A · +1.8 pt")}>
          <path d="M0 100 H330" className="stroke-border" strokeWidth="1" />
          <path
            d="M0 25 H330 M0 62 H330"
            className="stroke-border/60"
            strokeWidth="1"
            strokeDasharray="2 4"
          />
          <path
            d="M0 74 C60 46 120 34 200 30 S300 44 330 56"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeDasharray="3 3"
            opacity=".3"
          />
          <path
            d="M0 68 C60 38 120 26 200 22 S300 34 330 46"
            fill="none"
            stroke={OK}
            strokeWidth="1.8"
          />
          <circle cx="190" cy="25" r="3" fill="none" stroke={OK} strokeWidth="1.6" />
          <text x="0" y="118" fontSize="9" className="fill-muted-foreground">
            0.1 A
          </text>
          <text x="296" y="118" fontSize="9" className="fill-muted-foreground">
            2 A
          </text>
          <text x="2" y="30" fontSize="9" className="fill-muted-foreground">
            95
          </text>
          <text x="2" y="105" fontSize="9" className="fill-muted-foreground">
            80
          </text>
        </WavePanel>

        <WavePanel
          title={gt("Loop gain · phase margin")}
          value="64°"
          unit={gt("@ 41 kHz · stable")}
        >
          <path d="M0 100 H330" className="stroke-border" strokeWidth="1" />
          <path
            d="M0 25 H330 M0 62 H330"
            className="stroke-border/60"
            strokeWidth="1"
            strokeDasharray="2 4"
          />
          <path
            d="M0 20 C80 22 140 30 200 52 S290 92 330 98"
            fill="none"
            stroke={PHASE}
            strokeWidth="1.8"
          />
          <path
            d="M0 92 C90 90 150 80 210 56 S300 26 330 22"
            fill="none"
            stroke={CROSS}
            strokeWidth="1.8"
            strokeDasharray="4 3"
          />
          <circle cx="196" cy="54" r="3" fill="none" stroke={PHASE} strokeWidth="1.6" />
          <text x="0" y="118" fontSize="9" className="fill-muted-foreground">
            10 Hz
          </text>
          <text x="292" y="118" fontSize="9" className="fill-muted-foreground">
            1 MHz
          </text>
        </WavePanel>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-3 px-3 pb-2 text-2xs text-muted-foreground/70">
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-0.5 w-4 rounded-sm" style={{ background: OK }} />
          {gt("run #12")}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="inline-block h-0.5 w-4 rounded-sm bg-muted-foreground/50" />
          {gt("run #11")}
        </span>
        <span className="ml-auto hidden @[520px]/canvas:inline">{gt("cursor 8.4 µs")}</span>
      </div>
    </div>
  );
}

function WavePanel(props: {
  title: string;
  value: string;
  unit: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-40 flex-col rounded-lg border border-border bg-card/40 p-2.5">
      <div className="flex shrink-0 items-baseline gap-2">
        <span className="text-2xs text-muted-foreground">{props.title}</span>
      </div>
      <div className="mt-0.5 flex shrink-0 items-baseline gap-2">
        <span className="font-mono text-sm font-medium tabular-nums text-foreground">
          {props.value}
        </span>
        <span className="truncate text-2xs text-muted-foreground/70">{props.unit}</span>
      </div>
      <svg viewBox="0 0 330 130" preserveAspectRatio="none" className="mt-1 min-h-0 w-full flex-1">
        {props.children}
      </svg>
    </div>
  );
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
