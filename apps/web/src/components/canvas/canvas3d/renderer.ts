import type { Geom3 } from "@jscad/modeling/src/geometries/types";

import { observeResize } from "~/lib/observeResize";

import type { Canvas3dComponent, Canvas3dScene, Canvas3dSide } from "./scene";
import type { ThreeBufferGeometry, ThreeMaterial, ThreeModule } from "./threeApi";

export type Canvas3dTheme = "light" | "dark";

export interface Canvas3dRenderer {
  setScene(scene: Canvas3dScene): void;
  setTheme(theme: Canvas3dTheme): void;
  setSide(side: Canvas3dSide): void;
  dispose(): void;
}

export interface Canvas3dRendererOptions {
  canvas: HTMLCanvasElement;
  scene: Canvas3dScene;
  theme: Canvas3dTheme;
  side?: Canvas3dSide;
}

interface Palette {
  substrate: string;
  copper: string;
  pad: string;
  silk: string;
  body: string;
  passive: string;
  metal: string;
}

const PALETTES: Record<Canvas3dTheme, Palette> = {
  light: {
    substrate: "#3d8160",
    copper: "#b4663c",
    pad: "#cda355",
    silk: "#eef4ea",
    body: "#2b3038",
    passive: "#a98a5c",
    metal: "#c4cad2",
  },
  dark: {
    substrate: "#1d4a35",
    copper: "#c9784a",
    pad: "#d9b26a",
    silk: "#cfe3d1",
    body: "#262b33",
    passive: "#9a7f52",
    metal: "#aab2bd",
  },
};

const MIN_POLAR = 0.12;
const MAX_POLAR = Math.PI - 0.12;
const TOP_POLAR = 0.95;
const ORBIT_SPEED = 0.006;
const ZOOM_SPEED = 0.0012;
const MAX_PIXEL_RATIO = 2;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

async function loadThree(): Promise<ThreeModule> {
  // @ts-expect-error -- three ships no bundled types and @types/three is not an apps/web dependency
  const loaded: unknown = await import("three");
  return loaded as ThreeModule;
}

function fitRadius(scene: Canvas3dScene): number {
  return Math.max(16, Math.hypot(scene.board.width, scene.board.height) * 1.8);
}

/**
 * Body tone follows footprint and height so connectors, ICs and passives read apart without
 * per-part colours from the design data.
 */
function componentColor(component: Canvas3dComponent, palette: Palette): string {
  if (component.heightZ >= 2.4) return palette.metal;
  if (Math.min(component.width, component.height) >= 2.4) return palette.body;
  return palette.passive;
}

export async function createCanvas3dRenderer(
  options: Canvas3dRendererOptions,
): Promise<Canvas3dRenderer> {
  const [three, cuboidModule, cylinderModule, subtractModule] = await Promise.all([
    loadThree(),
    import("@jscad/modeling/src/primitives/cuboid"),
    import("@jscad/modeling/src/primitives/cylinder"),
    import("@jscad/modeling/src/operations/booleans/subtract"),
  ]);
  const cuboid = cuboidModule.default;
  const cylinder = cylinderModule.default;
  const subtract = subtractModule.default;
  const { canvas } = options;

  const renderer = new three.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  renderer.setClearColor(0x000000, 0);

  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(36, 1, 0.5, 600);
  camera.up.set(0, 0, 1);

  const ambient = new three.HemisphereLight("#eef3fb", "#2a3138", 1.05);
  const keyLight = new three.DirectionalLight("#ffffff", 1.7);
  keyLight.position.set(28, -36, 70);
  const fillLight = new three.DirectionalLight("#dfe8f5", 0.55);
  fillLight.position.set(-40, 42, 30);
  scene.add(ambient, keyLight, fillLight);

  const content = new three.Group();
  scene.add(content);

  let theme = options.theme;
  let palette = PALETTES[theme];
  let model = options.scene;
  let resources: Array<{ dispose(): void }> = [];
  let theta = -Math.PI / 4;
  let radius = fitRadius(model);
  let polar = options.side === "bottom" ? Math.PI - TOP_POLAR : TOP_POLAR;
  const target: [number, number, number] = [0, 0, 0];
  let width = 0;
  let height = 0;
  let pixelRatio = 0;

  function toGeometry(geom: Geom3): ThreeBufferGeometry {
    const positions: Array<number> = [];
    for (const polygon of geom.polygons) {
      const vertices = polygon.vertices;
      const first = vertices[0];
      if (first === undefined) continue;
      // jscad emits planar, convex polygons; fan triangulation keeps the face normals honest.
      for (let index = 1; index < vertices.length - 1; index += 1) {
        const b = vertices[index];
        const c = vertices[index + 1];
        if (b === undefined || c === undefined) continue;
        positions.push(first[0], first[1], first[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      }
    }
    const geometry = new three.BufferGeometry();
    geometry.setAttribute("position", new three.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    return geometry;
  }

  let materials = new Map<string, ThreeMaterial>();
  let boxInstances = new Map<
    string,
    {
      readonly material: ThreeMaterial;
      readonly transforms: Array<readonly [number, number, number, number, number, number, number]>;
    }
  >();
  const unitBox = new three.BoxGeometry(1, 1, 1);
  const instanceMatrix = new three.Matrix4();

  function material(color: string, roughness: number, metalness: number) {
    const key = `${color}:${roughness}:${metalness}`;
    const cached = materials.get(key);
    if (cached !== undefined) return cached;
    const created = new three.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      flatShading: true,
    });
    resources.push(created);
    materials.set(key, created);
    return created;
  }

  function queueBox(
    size: readonly [number, number, number],
    position: readonly [number, number, number],
    rotation: number,
    color: string,
    roughness: number,
    metalness: number,
  ) {
    const key = `${color}:${roughness}:${metalness}`;
    let batch = boxInstances.get(key);
    if (batch === undefined) {
      batch = { material: material(color, roughness, metalness), transforms: [] };
      boxInstances.set(key, batch);
    }
    batch.transforms.push([
      size[0],
      size[1],
      size[2],
      position[0],
      position[1],
      position[2],
      rotation,
    ]);
  }

  function flushBoxes() {
    for (const batch of boxInstances.values()) {
      const mesh = new three.InstancedMesh(unitBox, batch.material, batch.transforms.length);
      for (let index = 0; index < batch.transforms.length; index += 1) {
        const [sx, sy, sz, tx, ty, tz, rotation] = batch.transforms[index]!;
        const c = Math.cos(rotation);
        const s = Math.sin(rotation);
        instanceMatrix.set(c * sx, -s * sy, 0, tx, s * sx, c * sy, 0, ty, 0, 0, sz, tz, 0, 0, 0, 1);
        mesh.setMatrixAt(index, instanceMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      content.add(mesh);
    }
  }

  function addGeometry(
    geom: Geom3,
    surface: ThreeMaterial,
    position?: [number, number, number],
    rotation = 0,
  ) {
    const geometry = toGeometry(geom);
    if (rotation !== 0) geometry.rotateZ(rotation);
    resources.push(geometry);
    const mesh = new three.Mesh(geometry, surface);
    if (position !== undefined) mesh.position.set(position[0], position[1], position[2]);
    content.add(mesh);
  }

  function addFaceFrame(
    face: number,
    direction: 1 | -1,
    inset: number,
    band: number,
    color: string,
    roughness: number,
    metalness: number,
  ) {
    const board = model.board;
    if (board.width <= (inset + band) * 2 || board.height <= (inset + band) * 2) return;
    const depth = board.height - (inset + band) * 2;
    const z = face + direction * 0.015;
    const strips: Array<[number, number, number, number]> = [
      [0, board.height / 2 - inset - band / 2, board.width - inset * 2, band],
      [0, -(board.height / 2 - inset - band / 2), board.width - inset * 2, band],
      [board.width / 2 - inset - band / 2, 0, band, depth],
      [-(board.width / 2 - inset - band / 2), 0, band, depth],
    ];
    for (const [x, y, sizeX, sizeY] of strips) {
      queueBox([sizeX, sizeY, 0.03], [x, y, z], 0, color, roughness, metalness);
    }
  }

  function build() {
    for (const resource of resources) resource.dispose();
    resources = [];
    materials = new Map();
    boxInstances = new Map();
    content.clear();

    const board = model.board;
    const holes = model.holes ?? [];
    if (holes.length === 0) {
      queueBox(
        [board.width, board.height, board.thickness],
        [0, 0, board.thickness / 2],
        0,
        palette.substrate,
        0.72,
        0.05,
      );
    } else {
      const plate = cuboid({
        size: [board.width, board.height, board.thickness],
        center: [0, 0, board.thickness / 2],
      });
      const cutters = holes.map((hole) =>
        cylinder({
          radius: hole.radius,
          height: board.thickness * 3,
          segments: 28,
          center: [hole.x, hole.y, board.thickness / 2],
        }),
      );
      addGeometry(
        subtract(plate, ...cutters),
        material(palette.substrate, 0.72, 0.05),
      );
    }

    for (const component of model.components) {
      const isTop = component.side === "top";
      const face = isTop ? board.thickness : 0;
      const bodyHeight = Math.max(0.2, component.heightZ);
      queueBox(
        [component.width, component.height, bodyHeight],
        [component.x, component.y, isTop ? face + bodyHeight / 2 : face - bodyHeight / 2],
        component.rotation,
        component.color ?? componentColor(component, palette),
        0.58,
        0.12,
      );
      queueBox(
        [component.width + 0.5, component.height + 0.5, 0.04],
        [component.x, component.y, isTop ? face + 0.02 : face - 0.02],
        component.rotation,
        palette.pad,
        0.42,
        0.75,
      );
    }

    for (const direction of [1, -1] as const) {
      const face = direction === 1 ? board.thickness : 0;
      addFaceFrame(face, direction, 0.7, 0.5, palette.copper, 0.45, 0.65);
      addFaceFrame(face, direction, 1.45, 0.18, palette.silk, 0.9, 0);
    }
    flushBoxes();
  }

  function applyCamera() {
    const sinPolar = Math.sin(polar);
    camera.position.set(
      target[0] + radius * Math.cos(theta) * sinPolar,
      target[1] + radius * Math.sin(theta) * sinPolar,
      target[2] + radius * Math.cos(polar),
    );
    camera.lookAt(target[0], target[1], target[2]);
  }

  function resize(): boolean {
    const nextWidth = canvas.clientWidth;
    const nextHeight = canvas.clientHeight;
    if (nextWidth === 0 || nextHeight === 0) return false;
    const nextRatio = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
    if (nextWidth !== width || nextHeight !== height || nextRatio !== pixelRatio) {
      width = nextWidth;
      height = nextHeight;
      pixelRatio = nextRatio;
      renderer.setPixelRatio(nextRatio);
      renderer.setSize(nextWidth, nextHeight, false);
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
    }
    return true;
  }

  // One render per input event, never a frame loop: nothing repaints while the board sits still.
  function render() {
    if (!resize()) return;
    applyCamera();
    renderer.render(scene, camera);
  }

  function pan(dx: number, dy: number) {
    const perPixel = (2 * radius * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, height);
    const rightX = -Math.sin(theta);
    const rightY = Math.cos(theta);
    const upX = -Math.cos(theta) * Math.cos(polar);
    const upY = -Math.sin(theta) * Math.cos(polar);
    const upZ = Math.sin(polar);
    const limitX = model.board.width;
    const limitY = model.board.height;
    target[0] = clamp(target[0] - rightX * dx * perPixel + upX * dy * perPixel, -limitX, limitX);
    target[1] = clamp(target[1] - rightY * dx * perPixel + upY * dy * perPixel, -limitY, limitY);
    target[2] = clamp(target[2] + upZ * dy * perPixel, -limitY, limitY);
  }

  let drag: { mode: "orbit" | "pan"; pointerId: number; x: number; y: number } | null = null;

  const onPointerDown = (event: PointerEvent) => {
    if (event.button > 2) return;
    event.preventDefault();
    drag = {
      mode: event.button === 0 && !event.shiftKey ? "orbit" : "pan",
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    };
    canvas.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (drag === null || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.mode === "orbit") {
      theta -= dx * ORBIT_SPEED;
      polar = clamp(polar - dy * ORBIT_SPEED, MIN_POLAR, MAX_POLAR);
    } else {
      pan(dx, dy);
    }
    render();
  };

  const endDrag = (event: PointerEvent) => {
    if (drag === null || event.pointerId !== drag.pointerId) return;
    drag = null;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  };

  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
    radius = clamp(radius * Math.exp(event.deltaY * ZOOM_SPEED), 8, 320);
    render();
  };

  const onContextMenu = (event: Event) => event.preventDefault();

  // A GPU reset drops the drawing buffer; repaint once the browser hands the context back.
  const onContextRestored = () => {
    width = 0;
    render();
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("contextmenu", onContextMenu);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  canvas.addEventListener("wheel", onWheel, { passive: false });

  const stopObserving = observeResize(canvas, () => render());

  build();
  render();

  return {
    setScene(next) {
      model = next;
      radius = fitRadius(next);
      target[0] = 0;
      target[1] = 0;
      target[2] = 0;
      build();
      render();
    },
    setTheme(next) {
      if (next === theme) return;
      theme = next;
      palette = PALETTES[next];
      build();
      render();
    },
    setSide(next) {
      polar = next === "top" ? TOP_POLAR : Math.PI - TOP_POLAR;
      render();
    },
    dispose() {
      stopObserving();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", endDrag);
      canvas.removeEventListener("pointercancel", endDrag);
      canvas.removeEventListener("contextmenu", onContextMenu);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      canvas.removeEventListener("wheel", onWheel);
      drag = null;
      for (const resource of resources) resource.dispose();
      resources = [];
      unitBox.dispose();
      content.clear();
      // Never force context loss: StrictMode remounts reuse this canvas, and a lost context
      // makes the next renderer fail in getShaderPrecisionFormat.
      renderer.dispose();
    },
  };
}
