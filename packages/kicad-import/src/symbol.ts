import {
  addDiagnostic,
  atomAt,
  childAtom,
  childNumber,
  children,
  hasFlag,
  KicadParseError,
  listHead,
  numberAt,
  parseSExpr,
  propertyMap,
} from "./sexpr.ts";
import type { SExprList } from "./sexpr.ts";
import { boundsFromPoints, readPlacement } from "./geometry.ts";
import type { KicadBoundingBox, KicadPoint } from "./geometry.ts";

export interface KicadSymbolPin {
  number: string;
  name: string;
  /** Electrical type as written: passive, power_in, input, ... */
  type: string;
  /** Connection point in the symbol's local, y-up frame. */
  at: KicadPoint;
  rotation: number;
  length: number;
  hidden: boolean;
}

export interface KicadSymbol {
  name: string;
  extends?: string;
  properties: Record<string, string>;
  pins: KicadSymbolPin[];
  /** Local coordinates: library symbols are y-up, unlike schematics and boards. */
  boundingBox?: KicadBoundingBox;
}

export interface KicadSymbolLibrary {
  version?: number;
  generator?: string;
  symbols: KicadSymbol[];
  diagnostics: string[];
}

const KNOWN_LIBRARY_ELEMENTS = new Set([
  "version",
  "generator",
  "generator_version",
  "uuid",
  "symbol",
  "embedded_fonts",
]);

export function parseKicadSym(source: string): KicadSymbolLibrary {
  const root = parseSExpr(source)[0];
  if (!root || listHead(root) !== "kicad_symbol_lib") {
    throw new KicadParseError("expected a (kicad_symbol_lib ...) root", 0, 1, 1);
  }
  const diagnostics: string[] = [];
  for (const item of root.items) {
    if (item.kind !== "list") continue;
    const head = listHead(item);
    if (head !== undefined && !KNOWN_LIBRARY_ELEMENTS.has(head)) {
      addDiagnostic(diagnostics, `unsupported symbol-library element "${head}"`);
    }
  }
  const symbols: KicadSymbol[] = [];
  for (const node of children(root, "symbol")) {
    const symbol = parseSymbolNode(node, diagnostics);
    if (symbol) symbols.push(symbol);
  }
  const version = childNumber(root, "version");
  const generator = childAtom(root, "generator");
  return {
    ...(version !== undefined ? { version } : {}),
    ...(generator !== undefined ? { generator } : {}),
    symbols,
    diagnostics,
  };
}

/** Accepts both a library entry and the embedded copy inside `lib_symbols` of a schematic. */
export function parseSymbolNode(node: SExprList, diagnostics: string[]): KicadSymbol | undefined {
  const name = atomAt(node, 1);
  if (name === undefined) {
    addDiagnostic(diagnostics, "symbol without a name");
    return undefined;
  }
  const pins: KicadSymbolPin[] = [];
  const points: KicadPoint[] = [];
  collectGeometry(node, pins, points);
  const bounds = boundsFromPoints(points);
  const extendsName = childAtom(node, "extends");
  return {
    name,
    ...(extendsName !== undefined ? { extends: extendsName } : {}),
    properties: propertyMap(node),
    pins,
    ...(bounds !== undefined ? { boundingBox: bounds } : {}),
  };
}

export function parsePin(node: SExprList): KicadSymbolPin | undefined {
  const at = readPlacement(node);
  if (!at) return undefined;
  const name = childAtom(node, "name") ?? "";
  const number = childAtom(node, "number") ?? "";
  const length = childNumber(node, "length") ?? 0;
  return {
    number,
    name,
    type: atomAt(node, 1) ?? "",
    at: { x: at.x, y: at.y },
    rotation: at.rotation,
    length,
    hidden: hasFlag(node, "hide"),
  };
}

/** Where a pin's line meets the symbol body, in the symbol's y-up frame. */
export function pinEndpoint(pin: KicadSymbolPin): KicadPoint {
  const radians = (pin.rotation * Math.PI) / 180;
  return {
    x: pin.at.x + Math.cos(radians) * pin.length,
    y: pin.at.y + Math.sin(radians) * pin.length,
  };
}

function collectGeometry(node: SExprList, pins: KicadSymbolPin[], points: KicadPoint[]): void {
  for (const item of node.items) {
    if (item.kind !== "list") continue;
    switch (listHead(item)) {
      case "symbol":
        collectGeometry(item, pins, points);
        break;
      case "pin": {
        const pin = parsePin(item);
        if (pin) {
          pins.push(pin);
          points.push(pin.at, pinEndpoint(pin));
        }
        break;
      }
      case "rectangle": {
        for (const name of ["start", "end"]) {
          const point = readPoint(item, name);
          if (point) points.push(point);
        }
        break;
      }
      case "polyline":
      case "polygon":
        points.push(...readPointList(item));
        break;
      case "circle": {
        const center = readPoint(item, "center");
        const radius = childNumber(item, "radius");
        if (!center || radius === undefined) break;
        points.push({ x: center.x - radius, y: center.y - radius });
        points.push({ x: center.x + radius, y: center.y + radius });
        break;
      }
      case "arc":
        for (const name of ["start", "mid", "end"]) {
          const point = readPoint(item, name);
          if (point) points.push(point);
        }
        break;
      default:
        break;
    }
  }
}

function readPoint(node: SExprList, name: string): KicadPoint | undefined {
  const point = readPlacement(node, name);
  return point ? { x: point.x, y: point.y } : undefined;
}

function readPointList(node: SExprList): KicadPoint[] {
  const pts = node.items.find(
    (item): item is SExprList => item.kind === "list" && listHead(item) === "pts",
  );
  if (!pts) return [];
  const points: KicadPoint[] = [];
  for (const xy of children(pts, "xy")) {
    const x = numberAt(xy, 1);
    const y = numberAt(xy, 2);
    if (x !== undefined && y !== undefined) points.push({ x, y });
  }
  return points;
}
