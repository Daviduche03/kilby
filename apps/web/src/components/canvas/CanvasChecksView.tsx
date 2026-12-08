import { useGT } from "gt-react";

import { cn } from "~/lib/utils";
import type { CircuitCheck } from "./circuitChecks";

export function CanvasChecksView(props: { checks: readonly CircuitCheck[] }) {
  const gt = useGT();
  if (props.checks.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-xs text-muted-foreground">
        {gt("No checks reported.")}
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <div className="mb-2 flex items-center gap-1.5 text-2xs text-muted-foreground">
        {gt("{count} checks", { count: props.checks.length })}
      </div>
      <div className="flex flex-col gap-1">
        {props.checks.map((check) => (
          <div
            key={check.id}
            className="flex gap-2 rounded-md border border-border bg-card/40 px-2 py-1.5"
          >
            <span
              className={cn(
                "mt-1 size-1.5 shrink-0 rounded-full",
                check.severity === "error" ? "bg-destructive" : "bg-warning",
              )}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-1.5">
                <span className="text-xs font-medium text-foreground">{check.title}</span>
                {check.ref === null ? null : (
                  <span className="font-mono text-2xs text-muted-foreground">{check.ref}</span>
                )}
              </div>
              <p className="mt-0.5 font-mono text-2xs break-words whitespace-pre-wrap text-muted-foreground">
                {check.message}
              </p>
              {check.fix === null ? null : (
                <p className="mt-1 text-2xs text-foreground/70">{check.fix}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
