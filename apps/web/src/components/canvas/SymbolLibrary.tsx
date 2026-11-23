import { useState } from "react";
import { useGT } from "gt-react";
import { getSvg, symbols } from "schematic-symbols";

import { cn } from "~/lib/utils";

const ALL_SYMBOLS = Object.keys(symbols).sort();

/** Thumbnails are generated once per symbol name and cached for the session. */
const thumbnails = new Map<string, string>();

function thumbnail(name: string): string {
  const cached = thumbnails.get(name);
  if (cached) return cached;
  const symbol = symbols[name as keyof typeof symbols];
  if (!symbol) return "";
  const svg = getSvg(symbol)
    // Library symbols carry {REF}/{VAL} placeholders; a thumbnail has no designator to show.
    .replace(/<text[\s\S]*?<\/text>/g, "")
    .replace(/<text[^>]*\/>/g, "")
    .replace(/width="[^"]*"/, "")
    .replace(/height="[^"]*"/, "")
    .replaceAll('stroke="black"', 'stroke="currentColor"')
    .replaceAll('fill="black"', 'fill="currentColor"')
    .replace("<svg", '<svg class="size-full" preserveAspectRatio="xMidYMid meet"');
  thumbnails.set(name, svg);
  return svg;
}

const LIMIT = 60;

export function SymbolLibrary(props: { onPlace: (symbolName: string) => void }) {
  const gt = useGT();
  const [query, setQuery] = useState("");

  const needle = query.trim().toLowerCase();
  const matches =
    needle === ""
      ? ALL_SYMBOLS
      : ALL_SYMBOLS.filter((name) => name.replaceAll("_", " ").includes(needle));

  const shown = matches.slice(0, LIMIT);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-border px-2">
        <span className="text-2xs font-medium text-foreground">{gt("Library")}</span>
        <span className="font-mono text-2xs text-muted-foreground/60">{matches.length}</span>
      </div>

      <div className="px-1.5 pt-1.5">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={gt("Search symbols…")}
          aria-label={gt("Search symbols")}
          className="h-6 w-full rounded border border-border bg-background px-1.5 text-2xs text-foreground placeholder:text-muted-foreground/60 focus:border-border focus:outline-none"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        <div className="grid grid-cols-3 gap-1">
          {shown.map((name) => (
            <button
              key={name}
              type="button"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData("text/canvas-symbol", name);
                event.dataTransfer.effectAllowed = "copy";
              }}
              onClick={() => props.onPlace(name)}
              className={cn(
                "group flex aspect-square cursor-pointer items-center justify-center rounded border border-border",
                "bg-background p-1 text-muted-foreground transition-colors",
                "hover:border-border hover:bg-accent/60 hover:text-foreground",
              )}
              // Thumbnail markup comes from the local symbol library, not from user input.
              dangerouslySetInnerHTML={{ __html: thumbnail(name) }}
            />
          ))}
        </div>
        {matches.length > LIMIT ? (
          <p className="mt-1.5 px-1 text-2xs text-muted-foreground/60">
            {gt("Showing {shown} of {total} · refine the search", {
              shown: LIMIT,
              total: matches.length,
            })}
          </p>
        ) : null}
        {matches.length === 0 ? (
          <p className="px-1 py-2 text-2xs text-muted-foreground/60">
            {gt("No matching symbols.")}
          </p>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-border px-1.5 py-1.5 text-2xs text-muted-foreground/60">
        {gt("Drag a symbol onto the sheet.")}
      </div>
    </div>
  );
}
