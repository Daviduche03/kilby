let viewerChunksWarmed = false;

function canWarmHeavyChunks(): boolean {
  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;
  return (
    connection?.saveData !== true &&
    connection?.effectiveType !== "slow-2g" &&
    connection?.effectiveType !== "2g"
  );
}

/** Loads the Board and 3D renderer chunks while a circuit thread sits idle. */
export function warmCircuitViewers(): void {
  if (viewerChunksWarmed) return;
  viewerChunksWarmed = true;
  if (!canWarmHeavyChunks()) return;
  void import("@tscircuit/pcb-viewer").catch(() => undefined);
  void import("@tscircuit/3d-viewer").catch(() => undefined);
}
