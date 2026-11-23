import { useGT } from "gt-react";
import { CANVAS_SAMPLE_DESIGN } from "./canvasDesign";

export function CanvasBomView() {
  const gt = useGT();
  const { lines, total } = CANVAS_SAMPLE_DESIGN.bom;
  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="text-2xs uppercase tracking-wide text-muted-foreground/70">
            <th className="border-b border-border px-2 pt-0 pb-1.5 text-left font-medium">
              {gt("Ref")}
            </th>
            <th className="border-b border-border px-2 pt-0 pb-1.5 text-left font-medium">
              {gt("Value")}
            </th>
            <th className="border-b border-border px-2 pt-0 pb-1.5 text-left font-medium">
              {gt("Part")}
            </th>
            <th className="border-b border-border px-2 pt-0 pb-1.5 text-left font-medium">
              {gt("Package")}
            </th>
            <th className="border-b border-border px-2 pt-0 pb-1.5 text-right font-medium">
              {gt("Stock")}
            </th>
            <th className="border-b border-border px-2 pt-0 pb-1.5 text-right font-medium">
              {gt("@1k")}
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.ref} className="hover:bg-accent/40">
              <td className="border-b border-border/40 px-2 py-1.5 font-mono text-2xs">
                {line.ref}
              </td>
              <td className="border-b border-border/40 px-2 py-1.5 font-mono text-2xs">
                {line.value}
              </td>
              <td className="truncate border-b border-border/40 px-2 py-1.5 text-muted-foreground">
                {line.part}
              </td>
              <td className="border-b border-border/40 px-2 py-1.5 font-mono text-2xs text-muted-foreground">
                {line.footprint}
              </td>
              <td className="border-b border-border/40 px-2 py-1.5 text-right">
                <span
                  className={
                    "inline-flex rounded border px-1 font-mono text-2xs tabular-nums " +
                    ("low" in line && line.low
                      ? "border-warning/30 bg-warning-surface text-warning-foreground"
                      : "border-border text-muted-foreground")
                  }
                >
                  {line.stock}
                </span>
              </td>
              <td className="border-b border-border/40 px-2 py-1.5 text-right font-mono text-2xs tabular-nums text-muted-foreground">
                {line.price}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
        <span>{gt("{count} lines", { count: lines.length })}</span>
        <span className="text-muted-foreground/40">·</span>
        <span className="font-mono">{gt("BOM {total} @ 1k", { total })}</span>
        <span className="text-muted-foreground/40">·</span>
        <span className="rounded border border-warning/30 bg-warning-surface px-1 text-warning-foreground">
          {gt("1 low stock")}
        </span>
      </div>
    </div>
  );
}
