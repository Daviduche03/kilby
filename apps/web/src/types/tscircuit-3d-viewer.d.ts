import type { ComponentType } from "react";

export const CadViewer: ComponentType<{
  circuitJson?: unknown[];
  autoRotateDisabled?: boolean;
  cameraType?: "orthographic" | "perspective";
  clickToInteractEnabled?: boolean;
  className?: string;
  referenceObject?: string | null;
  onCameraControllerReady?: (
    controller: {
      animateTo(config: {
        position: readonly [number, number, number];
        target?: readonly [number, number, number];
        up?: readonly [number, number, number];
        durationMs?: number;
      }): void;
      animateToPreset(preset: string): void;
    } | null,
  ) => void;
}>;
