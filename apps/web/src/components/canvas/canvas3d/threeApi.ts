// Structural slice of three's API that canvas3d/renderer.ts uses. three ships no bundled types and
// @types/three is not an apps/web dependency, so the renderer casts the one dynamic import here.

export interface ThreeVector3 {
  set(x: number, y: number, z: number): this;
}

export interface ThreeBufferAttribute {}

export interface ThreeBufferGeometry {
  setAttribute(name: string, attribute: ThreeBufferAttribute): this;
  computeVertexNormals(): void;
  rotateZ(angle: number): this;
  translate(x: number, y: number, z: number): this;
  dispose(): void;
}

export interface ThreeMatrix4 {
  set(
    n11: number,
    n12: number,
    n13: number,
    n14: number,
    n21: number,
    n22: number,
    n23: number,
    n24: number,
    n31: number,
    n32: number,
    n33: number,
    n34: number,
    n41: number,
    n42: number,
    n43: number,
    n44: number,
  ): this;
}

export interface ThreeMaterial {
  dispose(): void;
}

export interface ThreeMeshStandardMaterialParameters {
  color?: string | number;
  roughness?: number;
  metalness?: number;
  flatShading?: boolean;
}

export interface ThreeObject3D {
  position: ThreeVector3;
  add(...objects: ThreeObject3D[]): this;
  clear(): this;
}

export interface ThreeGroup extends ThreeObject3D {}

export interface ThreeScene extends ThreeObject3D {}

export interface ThreeMesh extends ThreeObject3D {}

export interface ThreeInstancedMesh extends ThreeObject3D {
  readonly instanceMatrix: { needsUpdate: boolean };
  setMatrixAt(index: number, matrix: ThreeMatrix4): void;
}

export interface ThreePerspectiveCamera extends ThreeObject3D {
  up: ThreeVector3;
  fov: number;
  aspect: number;
  lookAt(x: number, y: number, z: number): void;
  updateProjectionMatrix(): void;
}

export interface ThreeWebGLRendererParameters {
  canvas?: HTMLCanvasElement;
  antialias?: boolean;
  alpha?: boolean;
  powerPreference?: "default" | "high-performance" | "low-power";
}

export interface ThreeWebGLRenderer {
  setPixelRatio(value: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  setClearColor(color: string | number, alpha?: number): void;
  render(scene: ThreeObject3D, camera: ThreePerspectiveCamera): void;
  dispose(): void;
}

export interface ThreeModule {
  WebGLRenderer: new (parameters?: ThreeWebGLRendererParameters) => ThreeWebGLRenderer;
  Scene: new () => ThreeScene;
  Group: new () => ThreeGroup;
  Mesh: new (geometry?: ThreeBufferGeometry, material?: ThreeMaterial) => ThreeMesh;
  InstancedMesh: new (
    geometry: ThreeBufferGeometry,
    material: ThreeMaterial,
    count: number,
  ) => ThreeInstancedMesh;
  BoxGeometry: new (width?: number, height?: number, depth?: number) => ThreeBufferGeometry;
  Matrix4: new () => ThreeMatrix4;
  PerspectiveCamera: new (
    fov?: number,
    aspect?: number,
    near?: number,
    far?: number,
  ) => ThreePerspectiveCamera;
  HemisphereLight: new (
    skyColor?: string | number,
    groundColor?: string | number,
    intensity?: number,
  ) => ThreeObject3D;
  DirectionalLight: new (color?: string | number, intensity?: number) => ThreeObject3D;
  BufferGeometry: new () => ThreeBufferGeometry;
  Float32BufferAttribute: new (array: ArrayLike<number>, itemSize: number) => ThreeBufferAttribute;
  MeshStandardMaterial: new (parameters?: ThreeMeshStandardMaterialParameters) => ThreeMaterial;
}
