import {
  emptyCanvasDocument,
  type CanvasDocument,
  type CanvasDocumentPart,
} from "../canvasDocument";

/** One drawing in a design: a whole sheet of parts and wires, with its own undo history upstream. */
export interface CanvasSheet {
  id: string;
  name: string;
  document: CanvasDocument;
}

/** Every sheet of one design, and which sheet the canvas is showing. */
export interface CanvasSheets {
  sheets: CanvasSheet[];
  activeId: string;
}

export const CANVAS_SHEETS_VERSION = 1;

const sheetId = (number: number) => `sheet-${number}`;

/** The lowest unused sheet number, so ids stay readable and survive adding and removing. */
function freeSheetNumber(sheets: readonly CanvasSheet[]): number {
  const taken = new Set(sheets.map((sheet) => sheet.id));
  let number = sheets.length + 1;
  while (taken.has(sheetId(number))) number += 1;
  return number;
}

export function createSheets(document: CanvasDocument): CanvasSheets {
  return {
    sheets: [{ id: sheetId(1), name: "Sheet 1", document }],
    activeId: sheetId(1),
  };
}

/** Adds an empty sheet and shows it; a sheet the user cannot see is not worth adding. */
export function addSheet(sheets: CanvasSheets, name: string): CanvasSheets {
  const number = freeSheetNumber(sheets.sheets);
  const id = sheetId(number);
  const label = name.trim();
  return {
    sheets: [
      ...sheets.sheets,
      { id, name: label === "" ? `Sheet ${number}` : label, document: emptyCanvasDocument() },
    ],
    activeId: id,
  };
}

/** Removes a sheet and its document. The last sheet stays: a design always has one. */
export function removeSheet(sheets: CanvasSheets, id: string): CanvasSheets {
  if (sheets.sheets.length <= 1) return sheets;
  const index = sheets.sheets.findIndex((sheet) => sheet.id === id);
  if (index === -1) return sheets;
  const remaining = sheets.sheets.filter((_, entry) => entry !== index);
  const neighbour = remaining[Math.min(index, remaining.length - 1)]!;
  return {
    sheets: remaining,
    activeId: sheets.activeId === id ? neighbour.id : sheets.activeId,
  };
}

export function renameSheet(sheets: CanvasSheets, id: string, name: string): CanvasSheets {
  const label = name.trim();
  const current = sheets.sheets.find((sheet) => sheet.id === id);
  if (!current || label === "" || current.name === label) return sheets;
  return {
    sheets: sheets.sheets.map((sheet) => (sheet.id === id ? { ...sheet, name: label } : sheet)),
    activeId: sheets.activeId,
  };
}

export function activateSheet(sheets: CanvasSheets, id: string): CanvasSheets {
  if (sheets.activeId === id) return sheets;
  if (!sheets.sheets.some((sheet) => sheet.id === id)) return sheets;
  return { sheets: sheets.sheets, activeId: id };
}

export function updateActiveDocument(sheets: CanvasSheets, document: CanvasDocument): CanvasSheets {
  const current = sheets.sheets.find((sheet) => sheet.id === sheets.activeId);
  if (!current || current.document === document) return sheets;
  return {
    sheets: sheets.sheets.map((sheet) =>
      sheet.id === sheets.activeId ? { ...sheet, document } : sheet,
    ),
    activeId: sheets.activeId,
  };
}

export function activeDocument(sheets: CanvasSheets): CanvasDocument {
  const active = sheets.sheets.find((sheet) => sheet.id === sheets.activeId) ?? sheets.sheets[0];
  return active === undefined ? emptyCanvasDocument() : active.document;
}

export function serializeSheets(sheets: CanvasSheets): string {
  return JSON.stringify({
    version: CANVAS_SHEETS_VERSION,
    sheets: sheets.sheets,
    activeId: sheets.activeId,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPin(entry: unknown): boolean {
  return (
    isRecord(entry) &&
    typeof entry["name"] === "string" &&
    typeof entry["x"] === "number" &&
    Number.isFinite(entry["x"]) &&
    typeof entry["y"] === "number" &&
    Number.isFinite(entry["y"])
  );
}

/** Unknown fields are kept as they are: a newer canvas may have saved them. */
function readPart(entry: unknown): CanvasDocumentPart[] {
  if (!isRecord(entry)) return [];
  if (typeof entry["ref"] !== "string" || entry["ref"] === "") return [];
  if (typeof entry["value"] !== "string" || typeof entry["symbol"] !== "string") return [];
  if (typeof entry["x"] !== "number" || !Number.isFinite(entry["x"])) return [];
  if (typeof entry["y"] !== "number" || !Number.isFinite(entry["y"])) return [];
  if (!Array.isArray(entry["pins"]) || !entry["pins"].every(isPin)) return [];
  return [entry as unknown as CanvasDocumentPart];
}

function readWire(entry: unknown): Array<readonly [string, string]> {
  if (!Array.isArray(entry) || entry.length !== 2) return [];
  const [from, to] = entry;
  if (typeof from !== "string" || typeof to !== "string") return [];
  if (from === "" || to === "") return [];
  return [[from, to] as const];
}

/** A saved document with anything unreadable dropped, so one bad part cannot hide the sheet. */
function readDocument(entry: unknown): CanvasDocument {
  if (!isRecord(entry)) return emptyCanvasDocument();
  return {
    parts: Array.isArray(entry["parts"]) ? entry["parts"].flatMap(readPart) : [],
    wires: Array.isArray(entry["wires"]) ? entry["wires"].flatMap(readWire) : [],
  };
}

/** `null` for anything this version cannot show, so callers keep their current sheets instead. */
export function deserializeSheets(json: string): CanvasSheets | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || parsed["version"] !== CANVAS_SHEETS_VERSION) return null;
  const entries = Array.isArray(parsed["sheets"]) ? parsed["sheets"] : [];
  const seen = new Set<string>();
  const sheets = entries.flatMap((entry): CanvasSheet[] => {
    if (!isRecord(entry)) return [];
    const id = entry["id"];
    const name = entry["name"];
    if (typeof id !== "string" || id === "" || seen.has(id)) return [];
    if (typeof name !== "string") return [];
    seen.add(id);
    return [{ id, name, document: readDocument(entry["document"]) }];
  });
  if (sheets.length === 0) return null;
  const activeId = parsed["activeId"];
  return {
    sheets,
    activeId: typeof activeId === "string" && seen.has(activeId) ? activeId : sheets[0]!.id,
  };
}
