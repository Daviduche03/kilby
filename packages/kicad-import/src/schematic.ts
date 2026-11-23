import {
  addDiagnostic,
  atomAt,
  childAtom,
  childNumber,
  children,
  KicadParseError,
  listHead,
  parseSExpr,
  propertyMap,
} from "./sexpr.ts";
import type { SExprList } from "./sexpr.ts";
import { readPlacement, readXyPoints } from "./geometry.ts";
import type { KicadBoundingBox, KicadPlacement } from "./geometry.ts";
import { parseSymbolNode } from "./symbol.ts";
import type { KicadSymbol } from "./symbol.ts";
import { manufacturerPartNumber, nonEmpty } from "./kicadProperties.ts";

/** Schematic coordinates are millimetres with +Y down, matching KiCad's editor. */
export interface KicadSchematic {
  version?: number;
  generator?: string;
  paper?: string;
  titleBlock?: KicadTitleBlock;
  symbols: KicadSchematicSymbol[];
  wires: KicadWire[];
  junctions: KicadJunction[];
  labels: KicadLabel[];
  noConnects: KicadJunction[];
  diagnostics: string[];
}

export interface KicadTitleBlock {
  title?: string;
  date?: string;
  revision?: string;
  company?: string;
  comments: string[];
}

export interface KicadSchematicSymbol {
  /** Library id as placed, e.g. `Device:R`. */
  libraryId: string;
  /** Sheet reference, absent when the symbol is not annotated. */
  reference?: string;
  value?: string;
  footprint?: string;
  manufacturerPartNumber?: string;
  unit: number;
  /** Millimetres, degrees. */
  at: KicadPlacement;
  mirror?: "x" | "y";
  uuid?: string;
  properties: Record<string, string>;
  /** From the embedded `lib_symbols` entry; y-up local frame, so use its extents only. */
  boundingBox?: KicadBoundingBox;
}

export interface KicadWire {
  points: { x: number; y: number }[];
  uuid?: string;
}

export interface KicadJunction {
  at: { x: number; y: number };
  uuid?: string;
}

export interface KicadLabel {
  kind: "label" | "global_label" | "hierarchical_label";
  text: string;
  at: KicadPlacement;
  /** Global and hierarchical labels carry a shape such as `input` or `bidirectional`. */
  shape?: string;
  uuid?: string;
}

const PARSED_ELEMENTS = new Set([
  "version",
  "generator",
  "generator_version",
  "uuid",
  "paper",
  "title_block",
  "lib_symbols",
  "junction",
  "no_connect",
  "wire",
  "label",
  "global_label",
  "hierarchical_label",
  "symbol",
  "sheet_instances",
  "symbol_instances",
  "embedded_fonts",
]);

const UNMAPPED_ELEMENTS = new Set([
  "arc",
  "bus",
  "bus_alias",
  "bus_entry",
  "circle",
  "dimension",
  "group",
  "image",
  "netclass_flag",
  "polyline",
  "rectangle",
  "rule_area",
  "sheet",
  "table",
  "target",
  "text",
  "text_box",
]);

export function parseKicadSch(source: string): KicadSchematic {
  const root = parseSExpr(source)[0];
  if (!root || listHead(root) !== "kicad_sch") {
    throw new KicadParseError("expected a (kicad_sch ...) root", 0, 1, 1);
  }
  const diagnostics: string[] = [];
  for (const item of root.items) {
    if (item.kind !== "list") continue;
    const head = listHead(item);
    if (head === undefined || PARSED_ELEMENTS.has(head)) continue;
    if (UNMAPPED_ELEMENTS.has(head)) {
      addDiagnostic(diagnostics, `schematic element "${head}" is not mapped to Circuit JSON`);
    } else {
      addDiagnostic(diagnostics, `unsupported schematic element "${head}"`);
    }
  }

  const libSymbols = new Map<string, KicadSymbol>();
  for (const libSymbolsNode of children(root, "lib_symbols")) {
    for (const symbolNode of children(libSymbolsNode, "symbol")) {
      const symbol = parseSymbolNode(symbolNode, diagnostics);
      if (symbol) libSymbols.set(symbol.name, symbol);
    }
  }

  const symbols: KicadSchematicSymbol[] = [];
  for (const node of children(root, "symbol")) {
    const symbol = parsePlacedSymbol(node, libSymbols, diagnostics);
    if (symbol) symbols.push(symbol);
  }

  const wires: KicadWire[] = [];
  for (const node of children(root, "wire")) {
    const points = readXyPoints(children(node, "pts")[0]);
    const uuid = childAtom(node, "uuid");
    wires.push({ points, ...(uuid !== undefined ? { uuid } : {}) });
  }

  const junctions: KicadJunction[] = [];
  const noConnects: KicadJunction[] = [];
  for (const node of children(root, "junction")) {
    const at = readPlacement(node);
    if (!at) continue;
    const uuid = childAtom(node, "uuid");
    junctions.push({ at: { x: at.x, y: at.y }, ...(uuid !== undefined ? { uuid } : {}) });
  }
  for (const node of children(root, "no_connect")) {
    const at = readPlacement(node);
    if (!at) continue;
    const uuid = childAtom(node, "uuid");
    noConnects.push({ at: { x: at.x, y: at.y }, ...(uuid !== undefined ? { uuid } : {}) });
  }

  const labels: KicadLabel[] = [];
  for (const kind of ["label", "global_label", "hierarchical_label"] as const) {
    for (const node of children(root, kind)) {
      const text = atomAt(node, 1);
      const at = readPlacement(node);
      if (text === undefined || !at) continue;
      const uuid = childAtom(node, "uuid");
      const shape = childAtom(node, "shape");
      labels.push({
        kind,
        text,
        at,
        ...(shape !== undefined ? { shape } : {}),
        ...(uuid !== undefined ? { uuid } : {}),
      });
    }
  }

  const version = childNumber(root, "version");
  const generator = childAtom(root, "generator");
  const paper = childAtom(root, "paper");
  const titleBlockNode = children(root, "title_block")[0];
  const titleBlock = titleBlockNode ? parseTitleBlock(titleBlockNode) : undefined;

  return {
    ...(version !== undefined ? { version } : {}),
    ...(generator !== undefined ? { generator } : {}),
    ...(paper !== undefined ? { paper } : {}),
    ...(titleBlock !== undefined ? { titleBlock } : {}),
    symbols,
    wires,
    junctions,
    labels,
    noConnects,
    diagnostics,
  };
}

function parsePlacedSymbol(
  node: SExprList,
  libSymbols: ReadonlyMap<string, KicadSymbol>,
  diagnostics: string[],
): KicadSchematicSymbol | undefined {
  const libraryId = childAtom(node, "lib_id") ?? atomAt(node, 1) ?? "";
  const at = readPlacement(node);
  if (!at) {
    addDiagnostic(diagnostics, `symbol "${libraryId}" has no position and was skipped`);
    return undefined;
  }
  const properties = propertyMap(node);
  const uuid = childAtom(node, "uuid");
  const mirrorValue = childAtom(node, "mirror");
  const reference = resolveReference(node, properties);
  const value = nonEmpty(properties["Value"]);
  const footprint = nonEmpty(properties["Footprint"]);
  const partNumber = manufacturerPartNumber(properties);
  const boundingBox = libSymbols.get(libraryId)?.boundingBox;
  if (!libSymbols.has(libraryId)) {
    addDiagnostic(diagnostics, `no lib_symbols entry for "${libraryId}"; symbol size is unknown`);
  }
  return {
    libraryId,
    ...(reference !== undefined ? { reference } : {}),
    ...(value !== undefined ? { value } : {}),
    ...(footprint !== undefined ? { footprint } : {}),
    ...(partNumber !== undefined ? { manufacturerPartNumber: partNumber } : {}),
    unit: childNumber(node, "unit") ?? 1,
    at,
    ...(mirrorValue === "x" || mirrorValue === "y" ? { mirror: mirrorValue } : {}),
    ...(uuid !== undefined ? { uuid } : {}),
    properties,
    ...(boundingBox !== undefined ? { boundingBox } : {}),
  };
}

/** KiCad 7+ moves annotated references into `instances`; the property is the fallback. */
function resolveReference(
  node: SExprList,
  properties: Readonly<Record<string, string>>,
): string | undefined {
  const reference = nonEmpty(properties["Reference"]);
  if (reference !== undefined && !reference.endsWith("?")) return reference;
  for (const instances of children(node, "instances")) {
    for (const project of children(instances, "project")) {
      for (const path of children(project, "path")) {
        const annotated = nonEmpty(childAtom(path, "reference"));
        if (annotated !== undefined && !annotated.endsWith("?")) return annotated;
      }
    }
  }
  return undefined;
}

function parseTitleBlock(node: SExprList): KicadTitleBlock {
  const comments: string[] = [];
  for (const comment of children(node, "comment")) {
    const text = atomAt(comment, 2);
    if (text !== undefined) comments.push(text);
  }
  const title = childAtom(node, "title");
  const date = childAtom(node, "date");
  const revision = childAtom(node, "rev");
  const company = childAtom(node, "company");
  return {
    ...(title !== undefined ? { title } : {}),
    ...(date !== undefined ? { date } : {}),
    ...(revision !== undefined ? { revision } : {}),
    ...(company !== undefined ? { company } : {}),
    comments,
  };
}
