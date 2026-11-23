import type { ComponentType } from "react";

export const PCBViewer: ComponentType<{
  circuitJson?: unknown[];
  height?: number;
  renderer?: "webgpu" | "canvas";
  focusOnHover?: boolean;
}>;
