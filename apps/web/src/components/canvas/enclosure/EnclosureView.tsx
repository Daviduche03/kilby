import type { AnyCircuitElement } from "circuit-json";
import { useGT } from "gt-react";
import { useState } from "react";

import { Button } from "../../ui/button";
import {
  buildEnclosure,
  encodeStl,
  estimateGrams,
  type Triangle,
  type Vec3,
} from "./enclosureGeometry";

interface BoardOutline {
  readonly width: number;
  readonly height: number;
  readonly thickness: number;
}

const COS_30 = Math.cos(Math.PI / 6);
const SIN_30 = Math.sin(Math.PI / 6);
const LIGHT: Vec3 = { x: -0.38, y: -0.52, z: 0.76 };
const PREVIEW_PADDING = 14;

/** Only an imported or generated PCB carries an outline; the canvas alone has no physical size. */
function readBoardOutline(circuitJson: readonly AnyCircuitElement[]): BoardOutline | null {
  for (const element of circuitJson) {
    if (element.type !== "pcb_board") continue;
    const width = element.width ?? 0;
    const height = element.height ?? 0;
    if (width <= 0 || height <= 0) return null;
    return { width, height, thickness: element.thickness ?? 1.6 };
  }
  return null;
}

interface Face {
  readonly points: readonly [Vec3, Vec3, Vec3];
  readonly kind: "case" | "board";
  readonly shade: number;
  readonly depth: number;
}

function project(point: Vec3): { x: number; y: number } {
  return { x: (point.x - point.y) * COS_30, y: (point.x + point.y) * SIN_30 - point.z };
}

function faceNormal(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = c.z - a.z;
  const x = uy * vz - uz * vy;
  const y = uz * vx - ux * vz;
  const z = ux * vy - uy * vx;
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
}

function toFaces(triangles: readonly Triangle[], kind: Face["kind"]): Face[] {
  return triangles.map((triangle) => {
    const normal = faceNormal(triangle.a, triangle.b, triangle.c);
    const depth =
      (triangle.a.x + triangle.b.x + triangle.c.x) / 3 +
      (triangle.a.y + triangle.b.y + triangle.c.y) / 3 +
      (triangle.a.z + triangle.b.z + triangle.c.z) / 3;
    return {
      points: [triangle.a, triangle.b, triangle.c],
      kind,
      shade: Math.max(0, normal.x * LIGHT.x + normal.y * LIGHT.y + normal.z * LIGHT.z),
      depth,
    };
  });
}

interface CaseSizes {
  readonly boardWidth: number;
  readonly boardHeight: number;
  readonly boardThickness: number;
  readonly wall: number;
  readonly clearance: number;
  readonly floor: number;
  readonly height: number;
}

const DEFAULTS: CaseSizes = {
  boardWidth: 60,
  boardHeight: 40,
  boardThickness: 1.6,
  wall: 2,
  clearance: 1,
  floor: 2,
  height: 14,
};

export function EnclosureView({ circuitJson }: { circuitJson: readonly AnyCircuitElement[] }) {
  const gt = useGT();
  const outline = readBoardOutline(circuitJson);
  const [sizes, setSizes] = useState<CaseSizes>(() =>
    outline
      ? {
          ...DEFAULTS,
          boardWidth: round1(outline.width),
          boardHeight: round1(outline.height),
          boardThickness: round1(outline.thickness),
        }
      : DEFAULTS,
  );

  const model = buildEnclosure(sizes);
  // The board is inside the cavity, so it paints first and the near walls cover its front edge.
  // Sorting a plate-sized polygon against tall walls by centroid always puts it on the wrong side.
  const faces = [
    ...toFaces(boardPlate(sizes), "board"),
    ...toFaces(model.triangles, "case").sort((left, right) => left.depth - right.depth),
  ];

  const projected = faces.map((face) => face.points.map(project));
  const bounds = projected.reduce(
    (box, face) => {
      for (const point of face) {
        box.minX = Math.min(box.minX, point.x);
        box.maxX = Math.max(box.maxX, point.x);
        box.minY = Math.min(box.minY, point.y);
        box.maxY = Math.max(box.maxY, point.y);
      }
      return box;
    },
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity },
  );
  const viewWidth = Math.max(bounds.maxX - bounds.minX, 1);
  const viewHeight = Math.max(bounds.maxY - bounds.minY, 1);
  const viewBox = `${bounds.minX - PREVIEW_PADDING} ${bounds.minY - PREVIEW_PADDING} ${
    viewWidth + PREVIEW_PADDING * 2
  } ${viewHeight + PREVIEW_PADDING * 2}`;

  const grams = estimateGrams(model.volumeMm3);
  const fileName = `kilby-case-${Math.round(model.outer.width)}x${Math.round(
    model.outer.height,
  )}.stl`;

  const download = () => {
    const blob = new Blob([encodeStl(model.triangles, fileName)], { type: "model/stl" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const set =
    <Key extends keyof CaseSizes>(key: Key) =>
    (value: number) =>
      setSizes((current) => ({ ...current, [key]: value }));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-3 pt-2">
        <Chip>
          {gt("case {width}×{height}×{depth} mm", {
            width: round1(model.outer.width),
            height: round1(model.outer.height),
            depth: round1(model.outer.depth),
          })}
        </Chip>
        <Chip>{gt("{grams} g of PLA", { grams: round1(grams) })}</Chip>
        <div className="grow" />
        <Button variant="ghost-muted" size="micro" onClick={download}>
          {gt("Export STL")}
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col @[560px]/canvas:flex-row">
        <div className="flex min-h-48 flex-1 items-center justify-center p-3">
          <svg
            viewBox={viewBox}
            preserveAspectRatio="xMidYMid meet"
            className="h-full w-full text-foreground"
            role="img"
            aria-label={gt("Isometric preview of the case")}
          >
            {faces.map((face, index) => (
              <path
                key={faceKey(face)}
                d={pathFor(projected[index] ?? [])}
                fill="currentColor"
                fillOpacity={face.kind === "board" ? 0.28 : 0.05 + face.shade * 0.3}
                stroke="none"
                className={face.kind === "board" ? "text-info" : undefined}
              />
            ))}
          </svg>
        </div>

        <div className="w-full shrink-0 overflow-auto border-t border-border p-3 @[560px]/canvas:w-60 @[560px]/canvas:border-t-0 @[560px]/canvas:border-l">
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
              step={1}
              onChange={set("height")}
            />
          </div>
          <p className="mt-3 text-2xs leading-relaxed text-muted-foreground/70">
            {gt(
              "Open top, printable as-is. The board drops in over a {clearance} mm gap and rests on the floor.",
              { clearance: round1(sizes.clearance) },
            )}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-3 border-t border-border px-3 py-1.5 text-2xs text-muted-foreground/70">
        <span>{gt("volume {volume} cm³", { volume: round1(model.volumeMm3 / 1000) })}</span>
        <span>
          {gt("cavity {width}×{height}×{depth} mm", {
            width: round1(model.cavity.width),
            height: round1(model.cavity.height),
            depth: round1(model.cavity.depth),
          })}
        </span>
        <span className="ml-auto">
          {gt("{count} triangles", { count: String(model.triangles.length) })}
        </span>
      </div>
    </div>
  );
}

/** The board itself, so the case reads as a case and not a solid block. */
function boardPlate(sizes: CaseSizes): Triangle[] {
  const z = sizes.floor + sizes.boardThickness;
  const halfWidth = sizes.boardWidth / 2;
  const halfHeight = sizes.boardHeight / 2;
  const a: Vec3 = { x: -halfWidth, y: -halfHeight, z };
  const b: Vec3 = { x: halfWidth, y: -halfHeight, z };
  const c: Vec3 = { x: halfWidth, y: halfHeight, z };
  const d: Vec3 = { x: -halfWidth, y: halfHeight, z };
  return [
    { a, b, c },
    { a: a, b: c, c: d },
  ];
}

function faceKey(face: Face): string {
  return `${face.kind}:${face.points.map((point) => `${point.x},${point.y},${point.z}`).join("|")}`;
}

function pathFor(points: ReadonlyArray<{ x: number; y: number }>): string {
  return (
    points.map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`).join(" ") + "Z"
  );
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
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
