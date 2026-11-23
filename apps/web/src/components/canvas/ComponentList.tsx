import { useState } from "react";
import { msg, useGT, useMessages } from "gt-react";
import { Search } from "lucide-react";

import { cn } from "~/lib/utils";
import type { DesignPart } from "./sampleCircuit";

const KIND_LABEL = {
  IC: msg("Integrated circuits"),
  Passive: msg("Passives"),
  Other: msg("Other"),
} as const;

type Kind = keyof typeof KIND_LABEL;

function kindOf(part: DesignPart): Kind {
  if (part.symbol === "") return "IC";
  // oxlint-disable-next-line t3code/no-untranslated-copy -- a kind discriminator, not copy
  if (/resistor|capacitor|inductor|diode|led/.test(part.symbol)) return "Passive";
  // oxlint-disable-next-line t3code/no-untranslated-copy -- a kind discriminator, not copy
  return "Other";
}

export function ComponentList(props: {
  parts: readonly DesignPart[];
  selectedRef: string | null;
  onSelect: (ref: string | null) => void;
  emptyMessage?: string;
}) {
  const gt = useGT();
  const messages = useMessages();
  const [query, setQuery] = useState("");
  const selected = props.parts.find((part) => part.ref === props.selectedRef) ?? null;

  const needle = query.trim().toLowerCase();
  const matching = props.parts.filter(
    (part) =>
      needle === "" ||
      part.ref.toLowerCase().includes(needle) ||
      part.value.toLowerCase().includes(needle) ||
      part.symbol.replaceAll("_", " ").includes(needle),
  );

  const groups = (Object.keys(KIND_LABEL) as Kind[])
    .map((kind) => ({ kind, parts: matching.filter((part) => kindOf(part) === kind) }))
    .filter((group) => group.parts.length > 0);

  return (
    <div aria-label={gt("Components")} className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-border px-2">
        <span className="text-2xs font-medium text-foreground">{gt("Parts")}</span>
        <span className="font-mono text-2xs text-muted-foreground/60">{props.parts.length}</span>
      </div>

      <label className="relative mx-1.5 mt-1.5 block">
        <Search className="pointer-events-none absolute top-1/2 left-1.5 size-3 -translate-y-1/2 text-muted-foreground/60" />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={gt("Search")}
          aria-label={gt("Search components")}
          className="h-6 w-full rounded border border-border bg-background pr-1.5 pl-6 text-2xs text-foreground placeholder:text-muted-foreground/60 focus:border-border focus:outline-none"
        />
      </label>

      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5">
        {groups.map((group) => (
          <section key={group.kind} className="mb-2 last:mb-0">
            <div className="flex items-center gap-1 px-1 pb-0.5 text-2xs text-muted-foreground/60">
              {messages(KIND_LABEL[group.kind])}
              <span className="ml-auto font-mono">{group.parts.length}</span>
            </div>
            {group.parts.map((part) => (
              <button
                key={part.ref}
                type="button"
                onClick={() => props.onSelect(part.ref === props.selectedRef ? null : part.ref)}
                aria-pressed={part.ref === props.selectedRef}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-1 rounded px-1 py-1 text-left text-2xs transition-colors",
                  part.ref === props.selectedRef
                    ? "bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                )}
              >
                <span className="w-6 shrink-0 font-mono font-medium">{part.ref}</span>
                <span className="truncate font-mono">{part.value}</span>
                <span className="ml-auto shrink-0 font-mono text-2xs text-muted-foreground/50">
                  {part.pins.length}p
                </span>
              </button>
            ))}
          </section>
        ))}
        {props.parts.length === 0 ? (
          <p className="px-1 py-2 text-2xs text-muted-foreground/60">
            {props.emptyMessage ?? gt("Drag a symbol from the Library to start a design.")}
          </p>
        ) : groups.length === 0 ? (
          <p className="px-1 py-2 text-2xs text-muted-foreground/60">{gt("No matching parts.")}</p>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-border p-1.5">
        {selected ? (
          <>
            <div className="flex items-baseline gap-1">
              <span className="font-mono text-2xs font-semibold text-foreground">
                {selected.ref}
              </span>
              <span className="font-mono text-2xs text-muted-foreground">{selected.value}</span>
            </div>
            <div className="mt-1 flex items-center justify-between gap-1 text-2xs">
              <span className="text-muted-foreground/60">{gt("Symbol")}</span>
              <span className="truncate font-mono text-muted-foreground">
                {selected.symbol.replaceAll("_", " ")}
              </span>
            </div>
            <div className="mt-0.5 flex items-center justify-between gap-1 text-2xs">
              <span className="text-muted-foreground/60">{gt("Pins")}</span>
              <span className="font-mono text-muted-foreground">{selected.pins.length}</span>
            </div>
          </>
        ) : (
          <p className="text-2xs text-muted-foreground/60">{gt("Select a part to inspect it.")}</p>
        )}
      </div>
    </div>
  );
}
