import type { ComponentType, CSSProperties } from "react";

export const SchematicViewer: ComponentType<{
  circuitJson: unknown[];
  className?: string;
  containerStyle?: CSSProperties;
  searchEnabled?: boolean;
  netHoverHighlightEnabled?: boolean;
  clickToInteractEnabled?: boolean;
  colorOverrides?: { schematic?: Record<string, string | boolean> };
}>;
