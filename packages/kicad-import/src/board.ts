import {
  addDiagnostic,
  atomAt,
  atomValues,
  childAtom,
  childNumber,
  children,
  KicadParseError,
  listHead,
  numberAt,
  parseSExpr,
  propertyMap,
} from "./sexpr.ts";
import type { SExprList } from "./sexpr.ts";
import { boundsFromPoints, readPlacement, readXyPoints, transformBounds } from "./geometry.ts";
import type { KicadBoundingBox, KicadPlacement, KicadPoint } from "./geometry.ts";
import { manufacturerPartNumber, nonEmpty } from "./kicadProperties.ts";

/** Board coordinates are millimetres with +Y down, matching KiCad's editor. */
export interface KicadBoard {
  version?: number;
  generator?: string;
  /** From `(general (thickness ...))`, millimetres. */
  thickness?: number;
  layers: KicadBoardLayer[];
  nets: KicadNet[];
  footprints: KicadFootprint[];
  segments: KicadSegment[];
  vias: KicadVia[];
  /** Axis-aligned extents of the Edge.Cuts geometry, in board millimetres. */
  edgeCutsBounds?: KicadBoundingBox;
  diagnostics: string[];
}

export interface KicadBoardLayer {
  name: string;
  type: string;
}

export interface KicadNet {
  code: number;
  name: string;
}

export interface KicadFootprint {
  /** Library link as written, e.g. `Package_SO:SOIC-8_3.9x4.9mm_P1.27mm`. */
  libraryLink: string;
  reference?: string;
  value?: string;
  manufacturerPartNumber?: string;
  layer: string;
  at: KicadPlacement;
  properties: Record<string, string>;
  pads: KicadPad[];
  /** Board coordinates, already rotated and translated. */
  boundingBox?: KicadBoundingBox;
}

export interface KicadPad {
  number: string;
  type: string;
  shape?: string;
  /** Footprint-local position and absolute rotation. */
  at: KicadPlacement;
  size: { width: number; height: number };
  layers: string[];
  net?: string;
}

export interface KicadSegment {
  start: KicadPoint;
  end: KicadPoint;
  width: number;
  layer: string;
  net?: string;
}

export interface KicadVia {
  at: KicadPoint;
  size: number;
  drill?: number;
  layers: string[];
  net?: string;
}

const PARSED_ELEMENTS = new Set([
  "version",
  "generator",
  "generator_version",
  "general",
  "paper",
  "layers",
  "setup",
  "net",
  "footprint",
  "module",
  "segment",
  "arc",
  "via",
  "gr_line",
  "gr_rect",
  "gr_arc",
  "gr_circle",
  "gr_poly",
  "gr_curve",
  "property",
  "embedded_fonts",
]);

const UNMAPPED_ELEMENTS = new Set([
  "dimension",
  "group",
  "gr_text",
  "gr_text_box",
  "image",
  "target",
  "zone",
]);

const EDGE_CUTS_LAYER = "Edge.Cuts";

export function parseKicadPcb(source: string): KicadBoard {
  const root = parseSExpr(source)[0];
  if (!root || listHead(root) !== "kicad_pcb") {
    throw new KicadParseError("expected a (kicad_pcb ...) root", 0, 1, 1);
  }
  const diagnostics: string[] = [];
  for (const item of root.items) {
    if (item.kind !== "list") continue;
    const head = listHead(item);
    if (head === undefined || PARSED_ELEMENTS.has(head)) continue;
    if (UNMAPPED_ELEMENTS.has(head)) {
      addDiagnostic(diagnostics, `board element "${head}" is not mapped to Circuit JSON`);
    } else {
      addDiagnostic(diagnostics, `unsupported board element "${head}"`);
    }
  }

  const layers: KicadBoardLayer[] = [];
  for (const layersNode of children(root, "layers")) {
    for (const item of layersNode.items) {
      if (item.kind !== "list") continue;
      const name = atomAt(item, 1);
      if (name === undefined) continue;
      layers.push({ name, type: atomAt(item, 2) ?? "" });
    }
  }

  const nets: KicadNet[] = [];
  for (const net of children(root, "net")) {
    const code = numberAt(net, 1);
    const name = atomAt(net, 2);
    if (code === undefined || name === undefined) continue;
    nets.push({ code, name });
  }

  const netNames = new Map<number, string>();
  for (const net of nets) netNames.set(net.code, net.name);

  const footprints: KicadFootprint[] = [];
  for (const node of [...children(root, "footprint"), ...children(root, "module")]) {
    const footprint = parseFootprint(node, diagnostics, netNames);
    if (footprint) footprints.push(footprint);
  }

  const segments: KicadSegment[] = [];
  for (const node of children(root, "segment")) {
    const start = readPoint(node, "start");
    const end = readPoint(node, "end");
    if (!start || !end) continue;
    const layer = childAtom(node, "layer") ?? "";
    const net = netName(node, netNames);
    segments.push({
      start,
      end,
      width: childNumber(node, "width") ?? 0,
      layer,
      ...(net !== undefined ? { net } : {}),
    });
  }

  const vias: KicadVia[] = [];
  for (const node of children(root, "via")) {
    const at = readPoint(node, "at");
    const size = childNumber(node, "size");
    if (!at || size === undefined) continue;
    const layersNode = children(node, "layers")[0];
    const viaLayers = layersNode ? atomValues(layersNode) : [];
    const drill = childNumber(node, "drill");
    const net = netName(node, netNames);
    vias.push({
      at,
      size,
      ...(drill !== undefined ? { drill } : {}),
      layers: viaLayers,
      ...(net !== undefined ? { net } : {}),
    });
  }

  const edgeCuts = collectEdgeCuts(root);
  if (!edgeCuts.bounds) {
    addDiagnostic(diagnostics, "no Edge.Cuts geometry; the board outline is unknown");
  }
  if (segments.length > 0 || vias.length > 0) {
    addDiagnostic(diagnostics, "board tracks and vias are parsed but not mapped to Circuit JSON");
  }

  const thickness = childNumber(children(root, "general")[0] ?? emptyList(), "thickness");
  const version = childNumber(root, "version");
  const generator = childAtom(root, "generator");

  return {
    ...(version !== undefined ? { version } : {}),
    ...(generator !== undefined ? { generator } : {}),
    ...(thickness !== undefined ? { thickness } : {}),
    layers,
    nets,
    footprints,
    segments,
    vias,
    ...(edgeCuts.bounds !== undefined ? { edgeCutsBounds: edgeCuts.bounds } : {}),
    diagnostics,
  };
}

function emptyList(): SExprList {
  return { kind: "list", items: [] };
}

function readPoint(node: SExprList, name: string): KicadPoint | undefined {
  const placement = readPlacement(node, name);
  return placement ? { x: placement.x, y: placement.y } : undefined;
}

/** Pads repeat the name, tracks only the code, so fall back to the board's net table. */
function netName(node: SExprList, netNames: ReadonlyMap<number, string>): string | undefined {
  const net = children(node, "net")[0];
  if (!net) return undefined;
  const explicit = nonEmpty(atomAt(net, 2));
  if (explicit !== undefined) return explicit;
  const code = numberAt(net, 1);
  return code === undefined ? undefined : nonEmpty(netNames.get(code));
}

function parseFootprint(
  node: SExprList,
  diagnostics: string[],
  netNames: ReadonlyMap<number, string>,
): KicadFootprint | undefined {
  const libraryLink = atomAt(node, 1) ?? "";
  const at = readPlacement(node);
  if (!at) {
    addDiagnostic(diagnostics, `footprint "${libraryLink}" has no position and was skipped`);
    return undefined;
  }
  const properties = propertyMap(node);
  for (const text of children(node, "fp_text")) {
    const kind = atomAt(text, 1);
    if (kind === "reference" || kind === "value") {
      const key = kind === "reference" ? "Reference" : "Value";
      properties[key] ??= atomAt(text, 2) ?? "";
    }
  }
  const pads: KicadPad[] = [];
  for (const padNode of children(node, "pad")) {
    const pad = parsePad(padNode, netNames);
    if (pad) pads.push(pad);
  }
  const local = footprintLocalBounds(node);
  const boundingBox = local ? transformBounds(local, at) : undefined;
  const reference = nonEmpty(properties["Reference"]);
  const value = nonEmpty(properties["Value"]);
  const partNumber = manufacturerPartNumber(properties);
  return {
    libraryLink,
    ...(reference !== undefined ? { reference } : {}),
    ...(value !== undefined ? { value } : {}),
    ...(partNumber !== undefined ? { manufacturerPartNumber: partNumber } : {}),
    layer: childAtom(node, "layer") ?? "",
    at,
    properties,
    pads,
    ...(boundingBox !== undefined ? { boundingBox } : {}),
  };
}

function parsePad(node: SExprList, netNames: ReadonlyMap<number, string>): KicadPad | undefined {
  const at = readPlacement(node);
  const sizeNode = children(node, "size")[0];
  if (!at || !sizeNode) return undefined;
  const width = numberAt(sizeNode, 1);
  const height = numberAt(sizeNode, 2) ?? width;
  if (width === undefined || height === undefined) return undefined;
  const layersNode = children(node, "layers")[0];
  const layers = layersNode ? atomValues(layersNode) : [];
  const shape = atomAt(node, 3);
  const net = netName(node, netNames);
  return {
    number: atomAt(node, 1) ?? "",
    type: atomAt(node, 2) ?? "",
    ...(shape !== undefined ? { shape } : {}),
    at,
    size: { width, height },
    layers,
    ...(net !== undefined ? { net } : {}),
  };
}

/** Pads and footprint graphics, in footprint-local millimetres. */
function footprintLocalBounds(node: SExprList): KicadBoundingBox | undefined {
  const points: KicadPoint[] = [];
  const collect = (point: KicadPoint | undefined) => {
    if (point) points.push(point);
  };
  for (const pad of children(node, "pad")) {
    const at = readPlacement(pad);
    const size = children(pad, "size")[0];
    if (!at || !size) continue;
    const width = numberAt(size, 1);
    const height = numberAt(size, 2) ?? width;
    if (width === undefined || height === undefined) continue;
    collect({ x: at.x - width / 2, y: at.y - height / 2 });
    collect({ x: at.x + width / 2, y: at.y + height / 2 });
  }
  for (const item of node.items) {
    if (item.kind !== "list") continue;
    switch (listHead(item)) {
      case "fp_line":
      case "fp_rect":
        collect(readPoint(item, "start"));
        collect(readPoint(item, "end"));
        break;
      case "fp_circle": {
        const center = readPoint(item, "center");
        const end = readPoint(item, "end");
        if (!center || !end) break;
        const radius = Math.hypot(end.x - center.x, end.y - center.y);
        collect({ x: center.x - radius, y: center.y - radius });
        collect({ x: center.x + radius, y: center.y + radius });
        break;
      }
      case "fp_arc":
        collect(readPoint(item, "start"));
        collect(readPoint(item, "mid"));
        collect(readPoint(item, "end"));
        break;
      case "fp_poly":
      case "fp_curve":
        points.push(...readXyPoints(children(item, "pts")[0]));
        break;
      default:
        break;
    }
  }
  return boundsFromPoints(points);
}

/** Every Edge.Cuts shape contributes points; only the extents are used. */
function collectEdgeCuts(root: SExprList): { bounds: KicadBoundingBox | undefined } {
  const points: KicadPoint[] = [];
  const add = (point: KicadPoint | undefined) => {
    if (point) points.push(point);
  };
  for (const node of root.items) {
    if (node.kind !== "list") continue;
    if (childAtom(node, "layer") !== EDGE_CUTS_LAYER) continue;
    switch (listHead(node)) {
      case "gr_line":
      case "gr_rect":
        add(readPoint(node, "start"));
        add(readPoint(node, "end"));
        break;
      case "gr_arc":
        add(readPoint(node, "start"));
        add(readPoint(node, "mid"));
        add(readPoint(node, "end"));
        break;
      case "gr_circle": {
        const center = readPoint(node, "center");
        const end = readPoint(node, "end");
        if (!center || !end) break;
        const radius = Math.hypot(end.x - center.x, end.y - center.y);
        add({ x: center.x - radius, y: center.y - radius });
        add({ x: center.x + radius, y: center.y + radius });
        break;
      }
      case "gr_poly":
      case "gr_curve":
        for (const point of readXyPoints(children(node, "pts")[0])) add(point);
        break;
      default:
        break;
    }
  }
  return { bounds: boundsFromPoints(points) };
}
