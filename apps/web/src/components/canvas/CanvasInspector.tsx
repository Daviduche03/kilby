import { useState, type ReactElement, type ReactNode } from "react";
import { msg, useGT, useMessages } from "gt-react";
import { ChevronDown, RotateCcw, RotateCw, Trash2, X } from "lucide-react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";
import type { DesignPart } from "./sampleCircuit";
import { symbolMeta } from "./symbolMeta";

const KIND_LABEL = {
  Passive: msg("Passive"),
  Semiconductor: msg("Semiconductor"),
  IC: msg("IC"),
  Power: msg("Power"),
  Connector: msg("Connector"),
  Other: msg("Other"),
} as const;

function symbolName(symbol: string): string {
  const words = symbol.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const formatMm = (mm: number) => mm.toFixed(2);

export function CanvasInspector(props: {
  part: DesignPart;
  onRotate: (by: 90 | -90) => void;
  onValueChange: (value: string) => void;
  onDelete: () => void;
  onClose: () => void;
}): ReactElement {
  const gt = useGT();
  const messages = useMessages();
  const [collapsed, setCollapsed] = useState(false);
  const meta = symbolMeta(props.part.symbol);
  const rotation = props.part.rotation ?? 0;

  return (
    <aside
      aria-label={gt("Part inspector")}
      className="absolute right-2 bottom-2 z-20 w-[230px] overflow-hidden rounded-lg border border-border bg-card/90 text-2xs shadow-composer-dark backdrop-blur"
    >
      <div className="flex h-7 items-center gap-1 border-b border-border px-1">
        <Button
          variant="ghost-muted"
          size="icon-tiny"
          aria-label={collapsed ? gt("Expand inspector") : gt("Collapse inspector")}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((value) => !value)}
        >
          <ChevronDown className={cn("transition-transform", collapsed && "-rotate-90")} />
        </Button>
        <span className="font-mono font-semibold text-foreground">{props.part.ref}</span>
        <span className="min-w-0 truncate text-muted-foreground">
          {messages(KIND_LABEL[meta.kind])} ·{" "}
          {props.part.symbol === "" ? gt("IC box") : symbolName(props.part.symbol)}
        </span>
        <Button
          variant="ghost-muted"
          size="icon-tiny"
          className="ml-auto"
          aria-label={gt("Close inspector")}
          onClick={props.onClose}
        >
          <X />
        </Button>
      </div>

      {collapsed ? null : (
        <div className="grid gap-2 p-2">
          <label className="grid gap-1">
            <span className="text-muted-foreground/70">{gt("Value")}</span>
            <input
              key={`${props.part.ref}:${props.part.value}`}
              defaultValue={props.part.value}
              aria-label={gt("Value of {ref}", { ref: props.part.ref })}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                props.onValueChange(event.currentTarget.value);
              }}
              onBlur={(event) => props.onValueChange(event.currentTarget.value)}
              className="h-6 w-full min-w-0 rounded border border-border bg-background px-1.5 font-mono text-2xs text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-border"
            />
          </label>

          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground/70">{gt("Rotation")}</span>
            <div className="flex items-center gap-1">
              <Button
                variant="ghost-muted"
                size="micro"
                aria-label={gt("Rotate {ref} counter-clockwise 90 degrees", {
                  ref: props.part.ref,
                })}
                onClick={() => props.onRotate(-90)}
              >
                <RotateCcw />
                <span>{gt("90°")}</span>
              </Button>
              <Button
                variant="ghost-muted"
                size="micro"
                aria-label={gt("Rotate {ref} clockwise 90 degrees", { ref: props.part.ref })}
                onClick={() => props.onRotate(90)}
              >
                <RotateCw />
                <span>{gt("90°")}</span>
              </Button>
              <span className="w-7 text-right font-mono text-foreground tabular-nums">
                {gt("{angle}°", { angle: rotation })}
              </span>
            </div>
          </div>

          <Row label={gt("Position")}>
            <span>{gt("x {x} mm", { x: formatMm(props.part.x) })}</span>
            <span className="px-0.5 text-muted-foreground/50">·</span>
            <span>{gt("y {y} mm", { y: formatMm(props.part.y) })}</span>
          </Row>

          <Row label={gt("Pins")}>
            <span>{props.part.pins.length}</span>
          </Row>
          <div className="flex flex-wrap gap-1">
            {props.part.pins.length === 0 ? (
              <span className="text-muted-foreground/60">{gt("None")}</span>
            ) : (
              props.part.pins.map((pin) => (
                <span
                  key={pin.name}
                  className="rounded bg-muted px-1 py-px font-mono text-3xs text-muted-foreground"
                >
                  {pin.name}
                </span>
              ))
            )}
          </div>

          <div className="pt-0.5">
            <Button variant="destructive" size="micro" className="w-full" onClick={props.onDelete}>
              <Trash2 />
              {gt("Delete part")}
            </Button>
          </div>
        </div>
      )}
    </aside>
  );
}

function Row(props: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="shrink-0 text-muted-foreground/70">{props.label}</span>
      <span className="flex min-w-0 items-center font-mono text-foreground tabular-nums">
        {props.children}
      </span>
    </div>
  );
}
