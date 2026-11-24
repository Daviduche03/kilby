import type { AnyCircuitElement } from "circuit-json";
import { CadViewer } from "@tscircuit/3d-viewer";

interface CameraController {
  animateToPreset(preset: string): void;
}

/**
 * tscircuit's own 3D viewer renders pads, traces, silkscreen, and CAD component models from
 * Circuit JSON. The app supplies the board; the viewer owns the camera and materials.
 */
export function Canvas3dView(props: { circuitJson: readonly AnyCircuitElement[] }) {
  const onControllerReady = (controller: CameraController | null) => {
    controller?.animateToPreset("Top Center Angled");
  };
  return (
    <div className="relative size-full">
      <CadViewer
        circuitJson={props.circuitJson as never}
        autoRotateDisabled
        referenceObject={null}
        onCameraControllerReady={onControllerReady}
      />
    </div>
  );
}
