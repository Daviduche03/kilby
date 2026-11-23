// oxlint-disable shadcn/no-raw-colors, t3code/no-untranslated-copy -- PCB layer and silkscreen colours, plus drawing dimensions, are not UI theme or copy.
import { useGT } from "gt-react";

const COPPER = "var(--canvas-copper)";
const COPPER_DIM = "var(--canvas-copper-dim)";
const PAD = "var(--canvas-pad)";
const SILK = "currentColor";
const WIRE = "var(--canvas-wire)";

export function CanvasBoardView() {
  const gt = useGT();
  return (
    <div className="relative flex min-h-0 flex-1 flex-col [--canvas-copper:#b4643c] [--canvas-copper-dim:#9b5734] [--canvas-pad:#c79a4e] [--canvas-wire:#14996a] dark:[--canvas-copper:#c9784a] dark:[--canvas-copper-dim:#8a5a3c] dark:[--canvas-pad:#d9b26a] dark:[--canvas-wire:#3ecf8e]">
      <div className="absolute inset-x-3 top-2 z-10 flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded border border-warning/30 bg-warning-surface px-1.5 py-0.5 text-2xs text-warning-foreground">
          {gt("stale · design changed at turn 7")}
        </span>
        <div className="grow" />
        <span className="hidden rounded border border-border bg-background/80 px-1.5 py-0.5 text-2xs text-muted-foreground backdrop-blur @[560px]/canvas:inline-flex">
          {gt("top copper · 4 layers")}
        </span>
        <button
          type="button"
          className="cursor-pointer rounded border border-border bg-background/80 px-1.5 py-0.5 text-2xs text-muted-foreground backdrop-blur hover:bg-foreground hover:text-background"
        >
          {gt("Re-render")}
        </button>
      </div>

      <svg viewBox="52 52 676 336" preserveAspectRatio="xMidYMid meet" className="h-full w-full">
        <defs>
          <pattern
            id="canvas-pour"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1="0" y1="0" x2="0" y2="6" stroke={COPPER} strokeWidth="1.1" opacity=".22" />
          </pattern>
          <filter id="canvas-glow" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="3.2" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        <rect
          x="70"
          y="70"
          width="620"
          height="290"
          rx="14"
          fill="color-mix(in srgb, currentColor 6%, transparent)"
          stroke="var(--canvas-board-edge, #2f6b4a)"
          strokeWidth="1.4"
        />
        <rect x="70" y="70" width="620" height="290" rx="14" fill="url(#canvas-pour)" />

        <g
          fill="color-mix(in srgb, currentColor 4%, transparent)"
          stroke="#4a4a52"
          strokeWidth="1.2"
        >
          <circle cx="92" cy="92" r="6" />
          <circle cx="668" cy="92" r="6" />
          <circle cx="92" cy="338" r="6" />
          <circle cx="668" cy="338" r="6" />
        </g>

        {/* bottom layer */}
        <g fill="none" stroke="#3f6285" strokeWidth="3" opacity=".38" strokeLinecap="round">
          <path d="M300 104 H596" />
          <path d="M430 300 H596" />
          <path d="M120 300 H300" />
        </g>

        {/* top copper, unfocused */}
        <g fill="none" strokeLinecap="round" opacity=".55">
          <path d="M128 195 H154" stroke={COPPER_DIM} strokeWidth="11" />
          <path d="M154 160 V140 H250" stroke={COPPER_DIM} strokeWidth="9" />
          <path d="M382 150 H472" stroke={COPPER_DIM} strokeWidth="9" />
          <path d="M596 176 H640" stroke={COPPER_DIM} strokeWidth="9" />
          <path d="M300 242 V300 H404" stroke={COPPER} strokeWidth="4" />
          <path d="M404 300 V290" stroke={COPPER} strokeWidth="4" />
          <path d="M620 246 V268" stroke={COPPER} strokeWidth="3" />
          <path d="M620 300 V308" stroke={COPPER} strokeWidth="3" />
          <path d="M382 210 H410 V246" stroke={COPPER} strokeWidth="3" />
        </g>

        {/* focused net: VOUT */}
        <g fill="none" stroke={WIRE} strokeLinecap="round" filter="url(#canvas-glow)">
          <path d="M472 176 H596" strokeWidth="10" opacity=".9" />
          <path d="M596 176 H620 V246" strokeWidth="8" opacity=".9" />
        </g>

        <g fill={PAD}>
          <rect x="118" y="184" width="12" height="22" rx="1.5" />
          <rect x="146" y="152" width="18" height="14" rx="1.5" />
          <rect x="146" y="194" width="18" height="14" rx="1.5" />
          <rect x="242" y="134" width="12" height="8" rx="1" />
          <rect x="242" y="146" width="12" height="8" rx="1" />
          <rect x="242" y="204" width="12" height="8" rx="1" />
          <rect x="242" y="216" width="12" height="8" rx="1" />
          <rect x="380" y="144" width="12" height="8" rx="1" />
          <rect x="380" y="206" width="12" height="8" rx="1" />
          <rect x="464" y="150" width="20" height="16" rx="1.5" />
          <rect x="464" y="186" width="20" height="16" rx="1.5" />
          <rect x="558" y="152" width="18" height="14" rx="1.5" />
          <rect x="558" y="194" width="18" height="14" rx="1.5" />
          <rect x="604" y="240" width="16" height="12" rx="1" />
          <rect x="604" y="264" width="16" height="12" rx="1" />
          <rect x="604" y="296" width="16" height="12" rx="1" />
          <rect x="604" y="320" width="16" height="12" rx="1" />
          <rect x="396" y="288" width="16" height="12" rx="1" />
          <rect x="638" y="170" width="18" height="14" rx="1" />
        </g>

        <g
          fill="color-mix(in srgb, currentColor 4%, transparent)"
          stroke="#8a8a94"
          strokeWidth="1.1"
        >
          <circle cx="300" cy="300" r="3" />
          <circle cx="596" cy="176" r="3" />
          <circle cx="410" cy="246" r="3" />
          <circle cx="596" cy="300" r="3" />
          <circle cx="300" cy="104" r="3" />
        </g>

        <rect
          x="250"
          y="118"
          width="132"
          height="124"
          rx="3"
          fill="color-mix(in srgb, currentColor 8%, transparent)"
          stroke="var(--canvas-ic-edge, #3b3f47)"
        />
        <text x="262" y="136" fontSize="9" fill={SILK} opacity=".8">
          U1
        </text>
        <text x="258" y="234" fontSize="7.5" fill={SILK} opacity=".45">
          TPS62130
        </text>
        <circle cx="262" cy="134" r="2.2" fill="#3b3f47" />

        <g
          fill="color-mix(in srgb, currentColor 8%, transparent)"
          stroke={SILK}
          strokeWidth="1"
          strokeOpacity=".4"
        >
          <rect x="112" y="178" width="24" height="34" rx="2" />
          <rect x="632" y="164" width="30" height="26" rx="2" />
        </g>

        <g fontSize="8" fill={SILK} opacity=".7">
          <text x="474" y="146">
            L1
          </text>
          <text x="150" y="148">
            C1
          </text>
          <text x="562" y="148">
            C2
          </text>
          <text x="608" y="236">
            R1
          </text>
          <text x="608" y="292">
            R2
          </text>
          <text x="400" y="284">
            R3
          </text>
          <text x="114" y="172">
            J1
          </text>
          <text x="638" y="160">
            J2
          </text>
        </g>
        <g stroke={SILK} strokeWidth="1" opacity=".35" fill="none">
          <rect x="460" y="146" width="28" height="62" rx="2" />
          <rect x="554" y="148" width="26" height="66" rx="2" />
        </g>

        <g fontSize="8.5" fontFamily="var(--font-mono)" fill="#4c8f6b">
          <text x="70" y="380">
            25.4 × 12.7 mm
          </text>
          <text x="512" y="380">
            0.8 mm / 0.2 mm · 4 layer
          </text>
          <text x="470" y="116">
            VOUT 1.8V
          </text>
          <text x="112" y="240">
            5V IN
          </text>
        </g>
      </svg>

      <div className="pointer-events-none absolute inset-x-3 bottom-2 hidden items-center gap-3 text-2xs text-muted-foreground/70 @[640px]/canvas:flex">
        <span>
          <span className="text-muted-foreground">{gt("Hover")}</span>{" "}
          {gt("a trace to highlight its net")}
        </span>
      </div>
    </div>
  );
}
