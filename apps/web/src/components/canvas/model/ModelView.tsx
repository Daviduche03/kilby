import type { AnyCircuitElement } from "circuit-json";
import type { EnvironmentId } from "@kilby/contracts";
import { useGT } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { useDirectoryEntries } from "../../files/useDirectoryEntries";
import { useProjectFileQuery } from "../../files/projectFilesQueryState";
import { Button } from "../../ui/button";
import { useLiveModel } from "./useLiveModel";
import type { CadModel } from "@kilby/cad/browser";

// A type alias rather than an interface so it satisfies CadParams' index signature.
type CaseSizes = {
  readonly boardWidth: number;
  readonly boardHeight: number;
  readonly boardThickness: number;
  readonly wall: number;
  readonly clearance: number;
  readonly floor: number;
  readonly height: number;
  readonly fillet: number;
  readonly portDiameter: number;
};

const DEFAULTS: CaseSizes = {
  boardWidth: 60,
  boardHeight: 40,
  boardThickness: 1.6,
  wall: 2,
  clearance: 1,
  floor: 2,
  height: 14,
  fillet: 2,
  portDiameter: 0,
};

const COS_30 = Math.cos(Math.PI / 6);
const SIN_30 = Math.sin(Math.PI / 6);
const LIGHT = { x: -0.38, y: -0.52, z: 0.76 };
const PREVIEW_PADDING = 14;

interface Face {
  readonly a: { x: number; y: number };
  readonly b: { x: number; y: number };
  readonly c: { x: number; y: number };
  readonly shade: number;
  readonly depth: number;
  readonly board: boolean;
}

function project(x: number, y: number, z: number): { x: number; y: number } {
  return { x: (x - y) * COS_30, y: (x + y) * SIN_30 - z };
}

/**
 * The preview is drawn straight from the solver's triangles, so what a user looks at and what they
 * export are the same geometry. Painter's order on the centroid is enough for a case: walls never
 * interpenetrate, and the board plate is drawn first so the near walls cover its edge.
 */
function facesOf(
  model: CadModel,
  board: { width: number; height: number; z: number } | null,
): Face[] {
  const { positions, indices } = model.mesh;
  const caseFaces: Face[] = [];

  for (let triangle = 0; triangle < indices.length; triangle += 3) {
    const a = (indices[triangle] ?? 0) * 3;
    const b = (indices[triangle + 1] ?? 0) * 3;
    const c = (indices[triangle + 2] ?? 0) * 3;
    const ax = positions[a] ?? 0;
    const ay = positions[a + 1] ?? 0;
    const az = positions[a + 2] ?? 0;
    const bx = positions[b] ?? 0;
    const by = positions[b + 1] ?? 0;
    const bz = positions[b + 2] ?? 0;
    const cx = positions[c] ?? 0;
    const cy = positions[c + 1] ?? 0;
    const cz = positions[c + 2] ?? 0;

    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz) || 1;

    caseFaces.push({
      a: project(ax, ay, az),
      b: project(bx, by, bz),
      c: project(cx, cy, cz),
      shade: Math.max(
        0,
        (nx / length) * LIGHT.x + (ny / length) * LIGHT.y + (nz / length) * LIGHT.z,
      ),
      depth: (ax + bx + cx + ay + by + cy + az + bz + cz) / 9,
      board: false,
    });
  }

  caseFaces.sort((left, right) => left.depth - right.depth);
  if (board === null) return caseFaces;

  const halfWidth = board.width / 2;
  const halfHeight = board.height / 2;
  const corners = [
    project(-halfWidth, -halfHeight, board.z),
    project(halfWidth, -halfHeight, board.z),
    project(halfWidth, halfHeight, board.z),
    project(-halfWidth, halfHeight, board.z),
  ] as const;

  return [
    { a: corners[0], b: corners[1], c: corners[2], shade: 1, depth: 0, board: true },
    { a: corners[0], b: corners[2], c: corners[3], shade: 1, depth: 0, board: true },
    ...caseFaces,
  ];
}

function faceKey(face: Face): string {
  return `${face.a.x},${face.a.y}:${face.b.x},${face.b.y}:${face.c.x},${face.c.y}`;
}

function pathFor(face: Face): string {
  return `M${face.a.x} ${face.a.y}L${face.b.x} ${face.b.y}L${face.c.x} ${face.c.y}Z`;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function download(bytes: Uint8Array, fileName: string, type: string): void {
  // Copy into a plain ArrayBuffer: `bytes` may be a view over shared memory, which Blob rejects.
  const buffer = new Uint8Array(bytes.byteLength);
  buffer.set(bytes);
  const url = URL.createObjectURL(new Blob([buffer], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** An imported PCB carries its outline; a canvas-only design has no physical size yet. */
function readBoardOutline(circuitJson: readonly AnyCircuitElement[]): Partial<CaseSizes> {
  for (const element of circuitJson) {
    if (element.type !== "pcb_board") continue;
    const width = element.width ?? 0;
    const height = element.height ?? 0;
    if (width <= 0 || height <= 0) return {};
    return {
      boardWidth: round1(width),
      boardHeight: round1(height),
      boardThickness: round1(element.thickness ?? 1.6),
    };
  }
  return {};
}

// A visible root folder, like the `.kilby` sheets themselves: dot-directories are easy for a
// listing to skip, and a model the user cannot find in their own tree is a model they cannot fix.
const MODEL_DIRS = ["cad", ".kilby/cad"] as const;
const SAMPLE_ID = "__sample__";
const REFRESH_MS = 3_000;

export function ModelView({
  circuitJson,
  environmentId,
  workspaceRoot,
}: {
  circuitJson: readonly AnyCircuitElement[];
  environmentId: EnvironmentId;
  workspaceRoot: string;
}) {
  const gt = useGT();
  const [sizes, setSizes] = useState<CaseSizes>(() => ({
    ...DEFAULTS,
    ...readBoardOutline(circuitJson),
  }));
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  const listing = useDirectoryEntries(environmentId, workspaceRoot);
  const models = listing.entries.filter(
    (entry) =>
      entry.kind === "file" &&
      entry.path.endsWith(".ts") &&
      MODEL_DIRS.some((dir) => entry.path.startsWith(`${dir}/`)),
  );
  // The built-in case is a deliberate choice, never the silent default: a sample shown while the
  // agent's part already exists is how a finished model looks broken.
  const active = selectedPath === SAMPLE_ID ? null : (selectedPath ?? models[0]?.path ?? SAMPLE_ID);
  const showSample = active === null;
  const file = useProjectFileQuery(environmentId, workspaceRoot, active, active !== null);
  const source = showSample ? null : (file.data?.contents ?? null);

  // The agent writes these files outside this panel, so the view follows the workspace instead of
  // waiting for a manual reload. Same three-second cadence the circuit sheet uses.
  const pollFiles = useEffectEvent(() => {
    for (const dir of MODEL_DIRS) void listing.load(dir);
    listing.refresh();
    file.refresh();
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- follows agent-written model files while the tab is open
  useEffect(() => {
    pollFiles();
    const timer = window.setInterval(() => pollFiles(), REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);

  // A model file carries its own defaults; the case form only drives the built-in enclosure.
  const live = useLiveModel(source, showSample ? sizes : {}, true);
  const model = live.model;
  const faces = model
    ? facesOf(
        model,
        showSample
          ? {
              width: sizes.boardWidth,
              height: sizes.boardHeight,
              z: sizes.floor + sizes.boardThickness,
            }
          : null,
      )
    : [];
  const points = faces.flatMap((face) => [face.a, face.b, face.c]);
  const bounds = points.reduce(
    (box, point) => ({
      minX: Math.min(box.minX, point.x),
      minY: Math.min(box.minY, point.y),
      maxX: Math.max(box.maxX, point.x),
      maxY: Math.max(box.maxY, point.y),
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );
  const viewBox =
    points.length === 0
      ? "0 0 1 1"
      : `${bounds.minX - PREVIEW_PADDING} ${bounds.minY - PREVIEW_PADDING} ${
          bounds.maxX - bounds.minX + PREVIEW_PADDING * 2
        } ${bounds.maxY - bounds.minY + PREVIEW_PADDING * 2}`;

  const set =
    <Key extends keyof CaseSizes>(key: Key) =>
    (value: number) =>
      setSizes((current) => ({ ...current, [key]: value }));

  const exportAs = (format: "stl" | "step") => {
    void live.exportFile(format).then((bytes) => {
      if (bytes === null) return;
      const name =
        active === null ? "kilby-case" : (active.split("/").at(-1) ?? "model").replace(/\.ts$/, "");
      download(bytes, `${name}.${format}`, format === "stl" ? "model/stl" : "application/step");
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 pt-2">
        <select
          value={active ?? SAMPLE_ID}
          onChange={(event) => setSelectedPath(event.currentTarget.value)}
          aria-label={gt("Model file")}
          className="h-6 max-w-48 rounded border border-border bg-background px-1 font-mono text-2xs text-foreground outline-none"
        >
          {models.map((entry) => (
            <option key={entry.path} value={entry.path}>
              {entry.path}
            </option>
          ))}
          <option value={SAMPLE_ID}>{gt("built-in case")}</option>
        </select>
        <Chip>
          {live.running
            ? gt("solving…")
            : model
              ? gt("{width}×{height}×{depth} mm", {
                  width: String(round1(model.bounds.max.x - model.bounds.min.x)),
                  height: String(round1(model.bounds.max.y - model.bounds.min.y)),
                  depth: String(round1(model.bounds.max.z - model.bounds.min.z)),
                })
              : gt("waiting")}
        </Chip>
        {model ? (
          <Chip>{gt("{volume} cm³", { volume: String(round1(model.volumeMm3 / 1000)) })}</Chip>
        ) : null}
        <div className="grow" />
        <Button
          variant="ghost-muted"
          size="micro"
          disabled={model === null}
          onClick={() => exportAs("stl")}
        >
          {gt("STL")}
        </Button>
        <Button
          variant="ghost-muted"
          size="micro"
          disabled={model === null}
          onClick={() => exportAs("step")}
        >
          {gt("STEP")}
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col @[560px]/canvas:flex-row">
        <div className="flex min-h-48 flex-1 items-center justify-center p-3">
          {faces.length > 0 ? (
            <svg
              viewBox={viewBox}
              preserveAspectRatio="xMidYMid meet"
              className="h-full w-full text-foreground"
              role="img"
              aria-label={gt("Isometric preview of the part")}
            >
              {faces.map((face) => (
                <path
                  key={faceKey(face)}
                  d={pathFor(face)}
                  fill="currentColor"
                  fillOpacity={face.board ? 0.26 : 0.05 + face.shade * 0.3}
                  stroke="none"
                  className={face.board ? "text-info" : undefined}
                />
              ))}
            </svg>
          ) : (
            <p className="max-w-xs text-center text-2xs leading-relaxed text-muted-foreground">
              {live.error ??
                (!showSample
                  ? gt("Waiting for {path}…", { path: active ?? "" })
                  : live.ready
                    ? gt("Building the case…")
                    : gt("Loading the solid modelling kernel. This happens once per session."))}
            </p>
          )}
        </div>

        <div className="w-full shrink-0 overflow-auto border-t border-border p-3 @[560px]/canvas:w-60 @[560px]/canvas:border-t-0 @[560px]/canvas:border-l">
          {showSample ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <NumberField
                  label={gt("Board width")}
                  value={sizes.boardWidth}
                  min={5}
                  onChange={set("boardWidth")}
                />
                <NumberField
                  label={gt("Board height")}
                  value={sizes.boardHeight}
                  min={5}
                  onChange={set("boardHeight")}
                />
                <NumberField
                  label={gt("Wall")}
                  value={sizes.wall}
                  min={0.6}
                  step={0.2}
                  onChange={set("wall")}
                />
                <NumberField
                  label={gt("Clearance")}
                  value={sizes.clearance}
                  min={0}
                  step={0.2}
                  onChange={set("clearance")}
                />
                <NumberField
                  label={gt("Floor")}
                  value={sizes.floor}
                  min={0.6}
                  step={0.2}
                  onChange={set("floor")}
                />
                <NumberField
                  label={gt("Inner height")}
                  value={sizes.height}
                  min={1}
                  onChange={set("height")}
                />
                <NumberField
                  label={gt("Corner fillet")}
                  value={sizes.fillet}
                  min={0}
                  step={0.5}
                  onChange={set("fillet")}
                />
                <NumberField
                  label={gt("Port Ø")}
                  value={sizes.portDiameter}
                  min={0}
                  onChange={set("portDiameter")}
                />
              </div>
              <p className="mt-3 text-2xs leading-relaxed text-muted-foreground/70">
                {gt(
                  "Open top, printable as-is. STEP keeps the exact surfaces; STL is what the slicer wants.",
                )}
              </p>
            </>
          ) : (
            <p className="text-2xs leading-relaxed text-muted-foreground/70">
              {gt(
                "Drawing {path}. Its parameters come from the model's own defaults, so the agent owns the numbers and this panel just shows the result.",
                { path: active ?? "" },
              )}
            </p>
          )}
          {live.error ? (
            <p className="mt-2 text-2xs leading-relaxed text-destructive">{live.error}</p>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-3 border-t border-border px-3 py-1.5 text-2xs text-muted-foreground/70">
        <span>{gt("{count} triangles", { count: String(model?.triangleCount ?? 0) })}</span>
        <span className="ml-auto">
          {showSample
            ? gt("built-in case · no models in cad/")
            : gt("from {name}", { name: active ?? "" })}
        </span>
      </div>
    </div>
  );
}

function NumberField(props: {
  label: string;
  value: number;
  min: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="grid gap-1">
      <span className="truncate text-2xs text-muted-foreground/70">{props.label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={props.min}
        step={props.step ?? 1}
        value={props.value}
        onChange={(event) => {
          const next = event.currentTarget.valueAsNumber;
          if (Number.isFinite(next)) props.onChange(next);
        }}
        className="h-6 w-full min-w-0 rounded border border-border bg-background px-1.5 font-mono text-2xs text-foreground outline-none focus:border-border"
      />
    </label>
  );
}

function Chip(props: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded border border-border px-1.5 py-0.5 text-2xs text-muted-foreground">
      {props.children}
    </span>
  );
}
