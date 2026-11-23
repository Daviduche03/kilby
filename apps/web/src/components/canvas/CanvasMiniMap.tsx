import type { CanvasDocument } from "@t3tools/contracts";
import { renderCanvasSvg } from "@t3tools/shared/canvasRender";

/** The hand-drawn circuit as a static thumbnail, generated from the same document. */
export function CanvasMiniMap(props: {
  parts: CanvasDocument["parts"];
  wires: ReadonlyArray<readonly [string, string]>;
  appearance?: "dark" | "light";
}) {
  const svg = renderCanvasSvg(
    {
      revision: 0,
      parts: props.parts,
      wires: props.wires.map(([from, to]) => ({ from, to })),
    },
    { appearance: props.appearance },
  );
  return (
    <div
      aria-hidden
      className="pointer-events-none size-full [&_svg]:block [&_svg]:size-full"
      // Locally generated SVG from the canvas document; no user HTML is interpolated.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
