import { getSvg, symbols } from "schematic-symbols";

import type { DesignPart, PartRotation } from "./sampleCircuit";
import { CANVAS_SYMBOL_SCALE } from "@t3tools/shared/canvasModel";
import { boxPins, type CanvasSymbolPin } from "@t3tools/shared/canvasSymbols";

/** Where the sheet puts a part's labels, relative to its box. */
export type CanvasLabelSide = "above" | "below" | "left" | "right";

/** Presentation the sheet toggles on a placed part. The netlist never reads it. */
export interface CanvasPartFlags {
  /** Mirrored across the part's own vertical axis, before its rotation is drawn. */
  mirrored?: boolean;
  /** Side the ref and value sit on. Omitted, the sheet picks `above`, or clear of a power rail. */
  labelSide?: CanvasLabelSide;
}

export type CanvasDocumentPart = DesignPart & CanvasPartFlags;

export interface CanvasDocument {
  parts: readonly CanvasDocumentPart[];
  wires: ReadonlyArray<readonly [string, string]>;
}

export type CanvasAction =
  | { type: "place"; part: DesignPart }
  | { type: "move"; ref: string; x: number; y: number }
  | { type: "rotate"; ref: string; by: 90 | -90 }
  | { type: "setRotation"; ref: string; rotation: PartRotation }
  | { type: "mirror"; ref: string }
  | { type: "setLabelSide"; ref: string; side: CanvasLabelSide }
  | { type: "setValue"; ref: string; value: string }
  | { type: "resize"; ref: string; sizeMm: number }
  | { type: "deletePart"; ref: string }
  | { type: "connect"; from: string; to: string }
  | { type: "wire"; from: string; to: string }
  | { type: "unwire"; from: string; to: string }
  | { type: "deleteWire"; index: number };

export const CANVAS_HISTORY_LIMIT = 100;

const EMPTY_DOCUMENT: CanvasDocument = Object.freeze({ parts: [], wires: [] });

export function emptyCanvasDocument(): CanvasDocument {
  return EMPTY_DOCUMENT;
}

/** The part a pin key (`"R1.2"`) belongs to. Pin names never contain dots. */
function pinPartRef(key: string): string {
  const dot = key.indexOf(".");
  return dot === -1 ? key : key.slice(0, dot);
}

function hasPin(doc: CanvasDocument, key: string): boolean {
  const dot = key.indexOf(".");
  if (dot === -1) return false;
  const ref = key.slice(0, dot);
  const pinName = key.slice(dot + 1);
  return doc.parts.some(
    (part) => part.ref === ref && part.pins.some((pin) => pin.name === pinName),
  );
}

const MIRRORED_FACING: Record<CanvasSymbolPin["facing"], CanvasSymbolPin["facing"]> = {
  left: "right",
  right: "left",
  up: "up",
  down: "down",
};

const symbolFrames = new Map<string, { minX: number; width: number } | null>();

/** The frame a symbol's pin coordinates are drawn in, the same viewBox `canvasGeometry` reads. */
function symbolFrame(symbolName: string): { minX: number; width: number } | null {
  const cached = symbolFrames.get(symbolName);
  if (cached !== undefined) return cached;
  const symbol = symbols[symbolName as keyof typeof symbols];
  const viewBox = symbol === undefined ? undefined : getSvg(symbol).match(/viewBox="([^"]+)"/)?.[1];
  const parts = viewBox?.split(/\s+/).map(Number);
  const frame =
    parts !== undefined && parts.length === 4 && Number.isFinite(parts[2])
      ? { minX: parts[0]!, width: parts[2]! || 1 }
      : null;
  symbolFrames.set(symbolName, frame);
  return frame;
}

/**
 * A part with its mirror folded into its pins. The shared geometry places pins from symbol
 * coordinates, so reflecting each pin inside the symbol's own frame is what keeps wires, leads and
 * hit targets on the legs of a mirrored symbol.
 */
export function withMirroredPins(part: CanvasDocumentPart): CanvasDocumentPart {
  if (part.mirrored !== true) return part;
  const frame = part.symbol === "" ? null : symbolFrame(part.symbol);
  return {
    ...part,
    pins: part.pins.map((pin) => ({
      ...pin,
      x: frame === null ? -pin.x : frame.minX * 2 + frame.width - pin.x,
      facing: MIRRORED_FACING[pin.facing],
    })),
  };
}

export function applyCanvasAction(doc: CanvasDocument, action: CanvasAction): CanvasDocument {
  switch (action.type) {
    case "place": {
      if (doc.parts.some((part) => part.ref === action.part.ref)) return doc;
      return { parts: [...doc.parts, action.part], wires: doc.wires };
    }
    case "move": {
      const current = doc.parts.find((part) => part.ref === action.ref);
      if (!current) return doc;
      if (current.x === action.x && current.y === action.y) return doc;
      return {
        parts: doc.parts.map((part) =>
          part.ref === action.ref ? { ...part, x: action.x, y: action.y } : part,
        ),
        wires: doc.wires,
      };
    }
    case "rotate": {
      const current = doc.parts.find((part) => part.ref === action.ref);
      if (!current) return doc;
      const rotation = current.rotation ?? 0;
      const next = (((rotation + action.by) % 360) + 360) % 360;
      return {
        parts: doc.parts.map((part) =>
          part.ref === action.ref ? { ...part, rotation: next as PartRotation } : part,
        ),
        wires: doc.wires,
      };
    }
    case "setRotation": {
      const current = doc.parts.find((part) => part.ref === action.ref);
      if (!current || current.rotation === action.rotation) return doc;
      return {
        parts: doc.parts.map((part) =>
          part.ref === action.ref ? { ...part, rotation: action.rotation } : part,
        ),
        wires: doc.wires,
      };
    }
    case "mirror": {
      const current = doc.parts.find((part) => part.ref === action.ref);
      if (!current) return doc;
      const flipped = { ...current };
      if (flipped.mirrored === true) delete flipped.mirrored;
      else flipped.mirrored = true;
      return {
        parts: doc.parts.map((part) => (part.ref === action.ref ? flipped : part)),
        wires: doc.wires,
      };
    }
    case "setLabelSide": {
      const current = doc.parts.find((part) => part.ref === action.ref);
      if (!current || current.labelSide === action.side) return doc;
      return {
        parts: doc.parts.map((part) =>
          part.ref === action.ref ? { ...part, labelSide: action.side } : part,
        ),
        wires: doc.wires,
      };
    }
    case "setValue": {
      const current = doc.parts.find((part) => part.ref === action.ref);
      if (!current || current.value === action.value) return doc;
      return {
        parts: doc.parts.map((part) =>
          part.ref === action.ref ? { ...part, value: action.value } : part,
        ),
        wires: doc.wires,
      };
    }
    case "resize": {
      const target = doc.parts.find((part) => part.ref === action.ref);
      if (!target || !Number.isFinite(action.sizeMm)) return doc;
      const sizeMm = Math.max(2, Math.min(48, action.sizeMm));
      if (target.sizeMm === sizeMm) return doc;
      // A generic box spreads its pins to match its new size; the server does the same.
      const pins =
        target.symbol === ""
          ? boxPins(
              target.pins.map((pin) => pin.name),
              sizeMm * CANVAS_SYMBOL_SCALE,
            )
          : target.pins;
      return {
        ...doc,
        parts: doc.parts.map((part) =>
          part.ref === action.ref ? { ...part, sizeMm, pins } : part,
        ),
      };
    }
    case "deletePart": {
      const parts = doc.parts.filter((part) => part.ref !== action.ref);
      if (parts.length === doc.parts.length) return doc;
      // A wire whose endpoint no longer exists can never be drawn or clicked away again.
      const wires = doc.wires.filter(
        ([from, to]) => pinPartRef(from) !== action.ref && pinPartRef(to) !== action.ref,
      );
      return { parts, wires };
    }
    case "connect": {
      const { from, to } = action;
      if (from === to) return doc;
      if (!hasPin(doc, from) || !hasPin(doc, to)) return doc;
      const existing = doc.wires.findIndex(
        ([a, b]) => (a === from && b === to) || (a === to && b === from),
      );
      if (existing !== -1) {
        return { parts: doc.parts, wires: doc.wires.filter((_, index) => index !== existing) };
      }
      return { parts: doc.parts, wires: [...doc.wires, [from, to] as const] };
    }
    case "wire": {
      const { from, to } = action;
      if (from === to) return doc;
      if (!hasPin(doc, from) || !hasPin(doc, to)) return doc;
      const existing = doc.wires.some(
        ([a, b]) => (a === from && b === to) || (a === to && b === from),
      );
      if (existing) return doc;
      return { parts: doc.parts, wires: [...doc.wires, [from, to] as const] };
    }
    case "unwire": {
      const { from, to } = action;
      const index = doc.wires.findIndex(
        ([a, b]) => (a === from && b === to) || (a === to && b === from),
      );
      if (index === -1) return doc;
      return { parts: doc.parts, wires: doc.wires.filter((_, entry) => entry !== index) };
    }
    case "deleteWire": {
      if (!Number.isInteger(action.index)) return doc;
      if (action.index < 0 || action.index >= doc.wires.length) return doc;
      return {
        parts: doc.parts,
        wires: doc.wires.filter((_, index) => index !== action.index),
      };
    }
  }
}

export interface CanvasHistory {
  past: CanvasDocument[];
  present: CanvasDocument;
  future: CanvasDocument[];
}

export function createCanvasHistory(doc: CanvasDocument): CanvasHistory {
  return { past: [], present: doc, future: [] };
}

export function dispatchCanvas(history: CanvasHistory, action: CanvasAction): CanvasHistory {
  const present = applyCanvasAction(history.present, action);
  if (present === history.present) return history;
  const past = [...history.past, history.present];
  return {
    past:
      past.length > CANVAS_HISTORY_LIMIT ? past.slice(past.length - CANVAS_HISTORY_LIMIT) : past,
    present,
    future: [],
  };
}

export function undoCanvas(history: CanvasHistory): CanvasHistory {
  if (history.past.length === 0) return history;
  return {
    past: history.past.slice(0, -1),
    present: history.past[history.past.length - 1]!,
    future: [history.present, ...history.future],
  };
}

export function redoCanvas(history: CanvasHistory): CanvasHistory {
  if (history.future.length === 0) return history;
  const [present, ...future] = history.future;
  return {
    past: [...history.past, history.present],
    present: present!,
    future,
  };
}
