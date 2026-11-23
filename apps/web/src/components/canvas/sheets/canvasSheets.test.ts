import { describe, expect, it } from "vite-plus/test";

import type { CanvasDocument, CanvasDocumentPart } from "../canvasDocument";
import {
  activateSheet,
  activeDocument,
  addSheet,
  CANVAS_SHEETS_VERSION,
  createSheets,
  deserializeSheets,
  removeSheet,
  renameSheet,
  serializeSheets,
  updateActiveDocument,
  type CanvasSheets,
} from "./canvasSheets";

function makePart(ref: string, x = 0, y = 0): CanvasDocumentPart {
  return {
    ref,
    value: "10 kΩ",
    x,
    y,
    symbol: "resistor_up",
    pins: [
      { name: "1", number: 1, x: 0, y: 2, facing: "up" },
      { name: "2", number: 2, x: 0, y: -2, facing: "down" },
    ],
  };
}

function makeDocument(...refs: string[]): CanvasDocument {
  return {
    parts: refs.map((ref) => makePart(ref)),
    wires: refs.length > 1 ? [[`${refs[0]}.1`, `${refs[1]}.2`]] : [],
  };
}

function withParts(sheets: CanvasSheets, ...refs: string[]): CanvasSheets {
  return updateActiveDocument(sheets, makeDocument(...refs));
}

describe("canvas sheets", () => {
  it("starts with one sheet holding the document it was given", () => {
    const document = makeDocument("R1");
    const sheets = createSheets(document);
    expect(sheets.sheets).toHaveLength(1);
    expect(activeDocument(sheets)).toBe(document);
    expect(sheets.sheets[0]).toMatchObject({ name: "Sheet 1", document });
  });

  it("adds an empty sheet and shows it", () => {
    const sheets = addSheet(createSheets(makeDocument("R1")), "Power");
    expect(sheets.sheets.map((sheet) => sheet.name)).toEqual(["Sheet 1", "Power"]);
    expect(activeDocument(sheets)).toEqual({ parts: [], wires: [] });
    expect(sheets.sheets[0]!.document.parts).toHaveLength(1);
    expect(new Set(sheets.sheets.map((sheet) => sheet.id)).size).toBe(2);

    const unnamed = addSheet(sheets, "   ");
    expect(unnamed.sheets[2]!.name).toBe("Sheet 3");
  });

  it("never reuses an id that is still in use", () => {
    let sheets = createSheets(makeDocument());
    sheets = addSheet(sheets, "Two");
    sheets = addSheet(sheets, "Three");
    sheets = removeSheet(sheets, "sheet-2");
    sheets = addSheet(sheets, "Four");
    expect(new Set(sheets.sheets.map((sheet) => sheet.id)).size).toBe(sheets.sheets.length);
  });

  it("removes a sheet and keeps the last one", () => {
    const one = createSheets(makeDocument("R1"));
    expect(removeSheet(one, one.activeId)).toBe(one);
    expect(removeSheet(one, "sheet-9")).toBe(one);

    const two = addSheet(one, "Second");
    const removed = removeSheet(two, "sheet-2");
    expect(removed.sheets.map((sheet) => sheet.name)).toEqual(["Sheet 1"]);
    expect(removed.activeId).toBe("sheet-1");
  });

  it("moves to a neighbour when the active sheet goes away", () => {
    let sheets = createSheets(makeDocument());
    sheets = addSheet(sheets, "Two");
    sheets = addSheet(sheets, "Three");
    sheets = activateSheet(sheets, "sheet-2");

    const removed = removeSheet(sheets, "sheet-2");
    expect(removed.activeId).toBe("sheet-3");
    expect(activeDocument(removed)).toEqual({ parts: [], wires: [] });

    const middle = removeSheet(activateSheet(removed, "sheet-3"), "sheet-3");
    expect(middle.activeId).toBe("sheet-1");
  });

  it("renames a sheet but not to nothing", () => {
    const sheets = createSheets(makeDocument());
    const renamed = renameSheet(sheets, sheets.activeId, "  Supply ");
    expect(renamed.sheets[0]!.name).toBe("Supply");
    expect(renameSheet(renamed, renamed.activeId, "   ")).toBe(renamed);
    expect(renameSheet(renamed, renamed.activeId, "Supply")).toBe(renamed);
    expect(renameSheet(renamed, "sheet-9", "Other")).toBe(renamed);
  });

  it("keeps each sheet's document when switching between them", () => {
    let sheets = createSheets(makeDocument("R1"));
    sheets = addSheet(sheets, "Load");
    const loadId = sheets.activeId;
    const supplyId = sheets.sheets[0]!.id;

    sheets = withParts(sheets, "R2", "R3");
    sheets = activateSheet(sheets, supplyId);
    expect(activeDocument(sheets).parts.map((part) => part.ref)).toEqual(["R1"]);

    sheets = withParts(sheets, "R4");
    sheets = activateSheet(sheets, loadId);
    expect(activeDocument(sheets).parts.map((part) => part.ref)).toEqual(["R2", "R3"]);

    sheets = activateSheet(sheets, supplyId);
    expect(activeDocument(sheets).parts.map((part) => part.ref)).toEqual(["R4"]);
    expect(activateSheet(sheets, "sheet-9")).toBe(sheets);
  });

  it("never mutates the sheets it is given", () => {
    const sheets = addSheet(createSheets(makeDocument("R1")), "Two");
    const snapshot = structuredClone(sheets);
    updateActiveDocument(sheets, makeDocument("R2"));
    addSheet(sheets, "Three");
    renameSheet(sheets, sheets.activeId, "Renamed");
    removeSheet(sheets, sheets.activeId);
    activateSheet(sheets, "sheet-1");
    expect(sheets).toEqual(snapshot);
  });
});

describe("canvas sheets serialisation", () => {
  it("round-trips every sheet and its flags", () => {
    let sheets = createSheets(makeDocument("R1", "R2"));
    sheets = updateActiveDocument(sheets, {
      parts: [makePart("R1"), { ...makePart("C1"), mirrored: true, labelSide: "left" }],
      wires: [["R1.1", "C1.2"]],
    });
    const populated = sheets;
    sheets = addSheet(sheets, "Power");
    expect(sheets.sheets).toHaveLength(2);

    const restored = deserializeSheets(serializeSheets(sheets));
    expect(JSON.parse(serializeSheets(sheets))).toMatchObject({ version: CANVAS_SHEETS_VERSION });
    expect(restored).toEqual(sheets);
    expect(restored?.sheets[0]?.document).toEqual(activeDocument(populated));
    expect(restored?.sheets[0]?.document.parts[1]).toMatchObject({
      ref: "C1",
      mirrored: true,
      labelSide: "left",
    });
  });

  it("ignores fields this version does not know", () => {
    const restored = deserializeSheets(
      JSON.stringify({
        version: 1,
        savedWith: "an older canvas",
        sheets: [
          {
            id: "sheet-1",
            name: "Main",
            colour: "red",
            document: {
              revision: 7,
              parts: [
                {
                  ...makePart("R1"),
                  mirrored: true,
                  variant: "0603",
                },
              ],
              wires: [["R1.1", "R1.2"]],
            },
          },
        ],
        activeId: "sheet-1",
      }),
    );

    expect(restored?.sheets.map((sheet) => sheet.name)).toEqual(["Main"]);
    expect(activeDocument(restored!)).toMatchObject({
      parts: [{ ref: "R1", mirrored: true, variant: "0603" }],
      wires: [["R1.1", "R1.2"]],
    });
  });

  it("refuses what it cannot show", () => {
    expect(deserializeSheets("not json")).toBeNull();
    expect(deserializeSheets("[]")).toBeNull();
    expect(deserializeSheets(JSON.stringify({ version: 2, sheets: [] }))).toBeNull();
    expect(deserializeSheets(JSON.stringify({ version: 1, sheets: [] }))).toBeNull();
    expect(
      deserializeSheets(JSON.stringify({ version: 1, sheets: [{ id: "sheet-1" }] })),
    ).toBeNull();
  });

  it("drops unreadable parts instead of the sheet", () => {
    const restored = deserializeSheets(
      JSON.stringify({
        version: 1,
        sheets: [
          {
            id: "sheet-1",
            name: "Main",
            document: { parts: [makePart("R1"), { ref: "R2" }], wires: [["R1.1"], "junk"] },
          },
        ],
        activeId: "missing",
      }),
    );

    expect(restored?.activeId).toBe("sheet-1");
    expect(activeDocument(restored!).parts.map((part) => part.ref)).toEqual(["R1"]);
    expect(activeDocument(restored!).wires).toEqual([]);
  });
});
