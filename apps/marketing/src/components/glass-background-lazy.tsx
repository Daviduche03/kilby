import { Suspense, lazy } from "react";

// The shader runtime is heavy; keep it out of the first bundle and let the cream show until it loads.
const GlassBackground = lazy(() =>
  import("./glass-background").then((module) => ({ default: module.GlassBackground })),
);

export function LazyGlassBackground() {
  return (
    <Suspense fallback={null}>
      <GlassBackground />
    </Suspense>
  );
}
