import { useGT, useMessages } from "gt-react";
import { CANVAS_SAMPLE_DESIGN } from "./canvasDesign";

const SEVERITY_DOT = {
  warning: "bg-warning",
  pass: "bg-success",
  todo: "bg-muted-foreground/40",
  error: "bg-destructive",
} as const;

const GROUP_DOT = {
  warn: "bg-warning",
  ok: "bg-success",
  muted: "bg-muted-foreground/40",
} as const;

export function CanvasChecksView() {
  const gt = useGT();
  const messages = useMessages();
  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      {CANVAS_SAMPLE_DESIGN.checks.map((group) => (
        <section key={group.group} className="mb-4 last:mb-0">
          <div className="mb-1.5 flex items-center gap-1.5 text-2xs text-muted-foreground">
            <span className={`size-1.5 rounded-full ${GROUP_DOT[group.tone]}`} />
            {messages(group.group)}
            <span className="ml-auto text-muted-foreground/60">{messages(group.detail)}</span>
          </div>
          <div className="flex flex-col gap-1">
            {group.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-2 rounded-md border border-border bg-card/40 px-2 py-1.5 transition-colors hover:border-border hover:bg-accent/40"
              >
                <span className={`size-1.5 shrink-0 rounded-full ${SEVERITY_DOT[item.severity]}`} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs text-foreground">{messages(item.title)}</div>
                  <div className="truncate font-mono text-2xs text-muted-foreground/70">
                    {item.meta}
                  </div>
                </div>
                {item.actions.map((action) => (
                  <button
                    key={action}
                    type="button"
                    className="shrink-0 cursor-pointer rounded border border-border px-1.5 py-0.5 text-2xs text-muted-foreground hover:bg-foreground hover:text-background"
                  >
                    {messages(action)}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </section>
      ))}
      <p className="text-2xs text-muted-foreground/50">{gt("Checks are sample data.")}</p>
    </div>
  );
}
