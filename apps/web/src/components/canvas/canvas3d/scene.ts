export type Canvas3dSide = "top" | "bottom";

export interface Canvas3dComponent {
  ref: string;
  /** Millimetres from the board centre along the board's long axis. */
  x: number;
  /** Millimetres from the board centre across the board. */
  y: number;
  /** Footprint size along x, before rotation. */
  width: number;
  /** Footprint size along y, before rotation. */
  height: number;
  /** Body height above the mounting surface. */
  heightZ: number;
  /** Radians about the board normal. */
  rotation: number;
  side: Canvas3dSide;
  color?: string;
}

export interface Canvas3dBoard {
  width: number;
  height: number;
  thickness: number;
}

export interface Canvas3dHole {
  x: number;
  y: number;
  radius: number;
}

export interface Canvas3dScene {
  board: Canvas3dBoard;
  components: Array<Canvas3dComponent>;
  holes?: Array<Canvas3dHole>;
}

/** Stands in for a design read from the workspace; matches the buck converter in the other tabs. */
export const SAMPLE_SCENE: Canvas3dScene = {
  board: { width: 25.4, height: 12.7, thickness: 1.6 },
  components: [
    { ref: "U1", x: -0.9, y: 0.6, width: 5, height: 5, heightZ: 0.9, rotation: 0, side: "top" },
    { ref: "L1", x: 4.6, y: 2.1, width: 4.2, height: 4.2, heightZ: 2, rotation: 0, side: "top" },
    { ref: "C1", x: -1.6, y: 4.6, width: 2, height: 1.25, heightZ: 0.9, rotation: 0, side: "top" },
    {
      ref: "C2",
      x: 8.6,
      y: 2.4,
      width: 2,
      height: 1.25,
      heightZ: 0.9,
      rotation: Math.PI / 2,
      side: "top",
    },
    {
      ref: "R1",
      x: 10.4,
      y: -0.6,
      width: 2,
      height: 1.25,
      heightZ: 0.55,
      rotation: 0,
      side: "top",
    },
    {
      ref: "R2",
      x: 10.4,
      y: -3.4,
      width: 2,
      height: 1.25,
      heightZ: 0.55,
      rotation: 0,
      side: "top",
    },
    { ref: "R3", x: 4.2, y: -4.6, width: 2, height: 1.25, heightZ: 0.55, rotation: 0, side: "top" },
    { ref: "J1", x: -7.6, y: 0, width: 9.2, height: 7.4, heightZ: 3, rotation: 0, side: "top" },
  ],
  holes: [
    { x: -11.2, y: 4.9, radius: 0.8 },
    { x: -11.2, y: -4.9, radius: 0.8 },
    { x: 11.2, y: 4.9, radius: 0.8 },
    { x: 11.2, y: -4.9, radius: 0.8 },
  ],
};

const DEFAULT_THICKNESS = 1.6;
const DEFAULT_COMPONENT_HEIGHT = 0.9;
const DEFAULT_HOLE_RADIUS = 0.4;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function pointFrom(value: unknown): { x: number; y: number } | undefined {
  if (!isRecord(value)) return undefined;
  const x = finiteNumber(value.x);
  const y = finiteNumber(value.y);
  return x === undefined || y === undefined ? undefined : { x, y };
}

function boardFrom(element: Record<string, unknown>): Canvas3dBoard | undefined {
  const width = finiteNumber(element.width);
  const height = finiteNumber(element.height);
  if (width === undefined || height === undefined || width <= 0 || height <= 0) return undefined;
  const thickness = finiteNumber(element.thickness);
  return {
    width,
    height,
    thickness: thickness !== undefined && thickness > 0 ? thickness : DEFAULT_THICKNESS,
  };
}

function componentFrom(
  element: Record<string, unknown>,
  centre: { x: number; y: number },
): Canvas3dComponent | undefined {
  const position = pointFrom(element.center) ?? pointFrom(element);
  const width = finiteNumber(element.width);
  const height = finiteNumber(element.height);
  if (
    position === undefined ||
    width === undefined ||
    height === undefined ||
    width <= 0 ||
    height <= 0
  ) {
    return undefined;
  }

  const degrees = finiteNumber(element.rotation) ?? 0;
  const ref =
    typeof element.ref === "string"
      ? element.ref
      : typeof element.name === "string"
        ? element.name
        : "?";
  const component: Canvas3dComponent = {
    ref,
    x: position.x - centre.x,
    y: position.y - centre.y,
    width,
    height,
    heightZ: Math.max(0.2, finiteNumber(element.height_z) ?? DEFAULT_COMPONENT_HEIGHT),
    rotation: (degrees * Math.PI) / 180,
    side: element.layer === "bottom" ? "bottom" : "top",
  };
  return typeof element.color === "string" ? { ...component, color: element.color } : component;
}

function holeFrom(
  element: Record<string, unknown>,
  centre: { x: number; y: number },
): Canvas3dHole | undefined {
  const position = pointFrom(element.center) ?? pointFrom(element);
  if (position === undefined) return undefined;
  const diameter = finiteNumber(element.hole_diameter) ?? finiteNumber(element.diameter);
  const radius =
    finiteNumber(element.radius) ?? (diameter === undefined ? DEFAULT_HOLE_RADIUS : diameter / 2);
  if (radius <= 0) return undefined;
  return { x: position.x - centre.x, y: position.y - centre.y, radius };
}

/**
 * Maps the subset of Circuit JSON the preview can draw. Anything missing falls back to defaults,
 * and an input with no board and no components falls back to the sample scene entirely.
 */
export function sceneFromCircuitJson(elements: readonly unknown[]): Canvas3dScene {
  let board: Canvas3dBoard | undefined;
  let centre = { x: 0, y: 0 };
  for (const element of elements) {
    if (!isRecord(element) || element.type !== "pcb_board") continue;
    const parsed = boardFrom(element);
    if (parsed === undefined) continue;
    board = parsed;
    centre = pointFrom(element.center) ?? pointFrom(element) ?? centre;
    break;
  }

  const components: Array<Canvas3dComponent> = [];
  const holes: Array<Canvas3dHole> = [];
  for (const element of elements) {
    if (!isRecord(element)) continue;
    if (element.type === "pcb_component") {
      const component = componentFrom(element, centre);
      if (component !== undefined) components.push(component);
    } else if (element.type === "pcb_hole") {
      const hole = holeFrom(element, centre);
      if (hole !== undefined) holes.push(hole);
    }
  }

  if (board === undefined && components.length === 0) return SAMPLE_SCENE;
  return { board: board ?? SAMPLE_SCENE.board, components, holes };
}
