import { useEffect, useRef, useState } from "react";
import { useGT } from "gt-react";

import { cn } from "~/lib/utils";
import type { Canvas3dRenderer, Canvas3dTheme } from "./canvas3d/renderer";
import { sceneFromCircuitJson, type Canvas3dSide } from "./canvas3d/scene";

const NO_ELEMENTS: readonly unknown[] = [];
const loadCanvas3dRenderer = () => import("./canvas3d/renderer");
const CHIP =
  "inline-flex items-center rounded border border-border bg-card/40 px-1.5 py-0.5 text-2xs text-muted-foreground";

export function Canvas3dView(props: { circuitJson?: readonly unknown[]; theme: Canvas3dTheme }) {
  const { circuitJson, theme } = props;
  const gt = useGT();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<Canvas3dRenderer | null>(null);
  const [side, setSide] = useState<Canvas3dSide>("top");
  const [failed, setFailed] = useState(false);
  // The renderer is created once; later changes reach it through the effects below.
  const initial = useRef({ circuitJson, theme, side });
  const scene = sceneFromCircuitJson(circuitJson ?? NO_ELEMENTS);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands new circuit data to the imperative renderer
  useEffect(() => {
    rendererRef.current?.setScene(scene);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- scene derives directly from circuitJson
  }, [circuitJson]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- hands a theme change to the imperative renderer
  useEffect(() => {
    rendererRef.current?.setTheme(theme);
  }, [theme]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- owns the WebGL context and its canvas listeners until unmount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    let cancelled = false;
    void (async () => {
      try {
        const { createCanvas3dRenderer } = await loadCanvas3dRenderer();
        const renderer = await createCanvas3dRenderer({
          canvas,
          scene: sceneFromCircuitJson(initial.current.circuitJson ?? NO_ELEMENTS),
          theme: initial.current.theme,
          side: initial.current.side,
        });
        if (cancelled) {
          renderer.dispose();
          return;
        }
        rendererRef.current = renderer;
      } catch (error) {
        if (cancelled) return;
        console.error("3D preview failed to start", error);
        setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  const selectSide = (next: Canvas3dSide) => {
    setSide(next);
    rendererRef.current?.setSide(next);
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <canvas
        ref={canvasRef}
        aria-label={gt("3D board preview")}
        className="absolute inset-0 h-full w-full cursor-grab touch-none select-none active:cursor-grabbing"
      />

      <div className="pointer-events-none absolute inset-x-3 top-2 z-10 flex flex-wrap items-center gap-1.5">
        <span className={CHIP}>{gt("{count} components", { count: scene.components.length })}</span>
        <span className={cn(CHIP, "hidden @[480px]/canvas:inline-flex")}>
          {gt("{width} × {height} mm", {
            width: scene.board.width.toFixed(1),
            height: scene.board.height.toFixed(1),
          })}
        </span>
        <div className="grow" />
        <div className="pointer-events-auto inline-flex items-center rounded border border-border bg-background/80 p-0.5 backdrop-blur">
          {(["top", "bottom"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={side === option}
              onClick={() => selectSide(option)}
              className={cn(
                "cursor-pointer rounded-xs px-1.5 py-0.5 text-2xs",
                side === option
                  ? "bg-accent/70 text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option === "top" ? gt("Top") : gt("Bottom")}
            </button>
          ))}
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-3 bottom-2 text-2xs text-muted-foreground/70">
        {failed
          ? gt("WebGL is unavailable, so the 3D preview cannot render.")
          : gt("Drag to orbit · wheel to zoom · shift-drag to pan")}
      </div>
    </div>
  );
}
