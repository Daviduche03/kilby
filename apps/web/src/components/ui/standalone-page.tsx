import type { ReactNode } from "react";

export function StandalonePage({ children }: { readonly children: ReactNode }) {
  return (
    // The page owns scrolling because root cannot scroll; safe centering keeps oversized cards top-aligned.
    <div className="flex h-full items-center-safe justify-center overflow-y-auto scrollbar-gutter-both bg-background px-4 py-10 text-foreground sm:px-6">
      <section className="dialog-glass w-full max-w-xl rounded-2xl border p-6">{children}</section>
    </div>
  );
}

export function StandalonePageHeader({
  context,
  title,
  description,
}: {
  readonly context?: ReactNode;
  readonly title: ReactNode;
  readonly description: ReactNode;
}) {
  return (
    <>
      <div className="flex items-baseline justify-between gap-3 text-muted-foreground">
        {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
        <span className="flex items-center gap-1.5" role="img" aria-label="Kilby">
          <svg
            aria-hidden="true"
            viewBox="0 0 200 200"
            className="size-4 shrink-0 fill-current text-brand"
          >
            <rect x="135" y="36" width="32" height="26" rx="5" transform="rotate(45 151 49)" />
            <rect x="33" y="138" width="32" height="26" rx="5" transform="rotate(45 49 151)" />
            <circle cx="100" cy="100" r="66" fill="none" stroke="currentColor" strokeWidth="23" />
            <circle cx="100" cy="100" r="37" fill="none" stroke="currentColor" strokeWidth="15" />
            <circle cx="100" cy="100" r="11" />
          </svg>
          {/* oxlint-disable-next-line t3code/no-untranslated-copy -- product wordmark */}
          <span className="text-lg font-medium tracking-tight">Kilby</span>
        </span>
        {context ? <span className="text-sm">{context}</span> : null}
      </div>
      <h1 className="mt-6 text-xl leading-tight font-semibold">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
    </>
  );
}
