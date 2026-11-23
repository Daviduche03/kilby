import { describe, expect, it } from "vite-plus/test";

import {
  applyCanvasAction,
  CANVAS_HISTORY_LIMIT,
  createCanvasHistory,
  dispatchCanvas,
  emptyCanvasDocument,
  redoCanvas,
  undoCanvas,
  withMirroredPins,
  type CanvasDocument,
} from "./canvasDocument";
import { pinFacing, pinOffset, pinPoint, symbolPins, type DesignPart } from "./sampleCircuit";

function makePart(ref: string, x = 0, y = 0): DesignPart {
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
  return { parts: refs.map((ref) => makePart(ref)), wires: [] };
}

describe("applyCanvasAction", () => {
  it("starts empty", () => {
    expect(emptyCanvasDocument()).toEqual({ parts: [], wires: [] });
  });

  it("places a part and refuses a duplicate ref", () => {
    const placed = applyCanvasAction(emptyCanvasDocument(), {
      type: "place",
      part: makePart("R1", 4, 5),
    });
    expect(placed.parts.map((part) => part.ref)).toEqual(["R1"]);

    expect(applyCanvasAction(placed, { type: "place", part: makePart("R1", 9, 9) })).toBe(placed);
  });

  it("connects a pair, then the same pair again disconnects it", () => {
    const connected = applyCanvasAction(makeDocument("R1", "R2"), {
      type: "connect",
      from: "R1.1",
      to: "R2.2",
    });
    expect(connected.wires).toEqual([["R1.1", "R2.2"]]);

    const reconnected = applyCanvasAction(connected, {
      type: "connect",
      from: "R2.2",
      to: "R1.1",
    });
    expect(reconnected.wires).toEqual([]);
  });

  it("ignores a pin connected to itself or to a pin that does not exist", () => {
    const document = makeDocument("R1", "R2");
    expect(applyCanvasAction(document, { type: "connect", from: "R1.1", to: "R1.1" })).toBe(
      document,
    );
    expect(applyCanvasAction(document, { type: "connect", from: "R1.1", to: "R2.9" })).toBe(
      document,
    );
    expect(applyCanvasAction(document, { type: "connect", from: "R1.1", to: "R9.1" })).toBe(
      document,
    );
  });

  it("drops every wire touching a deleted part", () => {
    const document: CanvasDocument = {
      parts: [makePart("R1"), makePart("R2"), makePart("R3")],
      wires: [
        ["R1.1", "R2.1"],
        ["R2.2", "R3.1"],
        ["R1.2", "R3.2"],
      ],
    };

    const deleted = applyCanvasAction(document, { type: "deletePart", ref: "R2" });
    expect(deleted.parts.map((part) => part.ref)).toEqual(["R1", "R3"]);
    expect(deleted.wires).toEqual([["R1.2", "R3.2"]]);
  });

  it("leaves the document alone when deleting an unknown part or wire", () => {
    const document: CanvasDocument = {
      parts: [makePart("R1")],
      wires: [["R1.1", "R1.2"]],
    };
    expect(applyCanvasAction(document, { type: "deletePart", ref: "R9" })).toBe(document);
    expect(applyCanvasAction(document, { type: "deleteWire", index: 1 })).toBe(document);
    expect(applyCanvasAction(document, { type: "deleteWire", index: -1 })).toBe(document);
    expect(applyCanvasAction(document, { type: "deleteWire", index: 0.5 })).toBe(document);
  });

  it("deletes a wire by index", () => {
    const document: CanvasDocument = {
      parts: [makePart("R1"), makePart("R2")],
      wires: [
        ["R1.1", "R2.1"],
        ["R1.2", "R2.2"],
      ],
    };
    const deleted = applyCanvasAction(document, { type: "deleteWire", index: 0 });
    expect(deleted.wires).toEqual([["R1.2", "R2.2"]]);
  });

  it("moves a known part and ignores an unknown one", () => {
    const document = makeDocument("R1");
    const moved = applyCanvasAction(document, { type: "move", ref: "R1", x: 12, y: -3 });
    expect(moved.parts[0]).toMatchObject({ ref: "R1", x: 12, y: -3 });
    expect(applyCanvasAction(document, { type: "move", ref: "R9", x: 12, y: -3 })).toBe(document);
    expect(applyCanvasAction(document, { type: "move", ref: "R1", x: 0, y: 0 })).toBe(document);
  });

  it("rotates a part in quarter turns and ignores an unknown one", () => {
    let document: CanvasDocument = { parts: [makePart("R1")], wires: [] };
    for (const expected of [90, 180, 270, 0]) {
      document = applyCanvasAction(document, { type: "rotate", ref: "R1", by: 90 });
      expect(document.parts[0]?.rotation).toBe(expected);
    }
    document = applyCanvasAction(document, { type: "rotate", ref: "R1", by: -90 });
    expect(document.parts[0]?.rotation).toBe(270);

    expect(applyCanvasAction(document, { type: "rotate", ref: "R9", by: 90 })).toBe(document);
  });

  it("sets a value and ignores an unknown part or an unchanged value", () => {
    const document = makeDocument("R1");
    const updated = applyCanvasAction(document, { type: "setValue", ref: "R1", value: "22 kΩ" });
    expect(updated.parts[0]).toMatchObject({ ref: "R1", value: "22 kΩ" });

    expect(applyCanvasAction(document, { type: "setValue", ref: "R9", value: "1 kΩ" })).toBe(
      document,
    );
    expect(applyCanvasAction(document, { type: "setValue", ref: "R1", value: "10 kΩ" })).toBe(
      document,
    );
  });

  it("never mutates the document it is given", () => {
    const document = makeDocument("R1", "R2");
    const snapshot = structuredClone(document);
    applyCanvasAction(document, { type: "connect", from: "R1.1", to: "R2.1" });
    applyCanvasAction(document, { type: "move", ref: "R1", x: 3, y: 4 });
    applyCanvasAction(document, { type: "mirror", ref: "R1" });
    applyCanvasAction(document, { type: "setLabelSide", ref: "R1", side: "right" });
    applyCanvasAction(document, { type: "deletePart", ref: "R1" });
    expect(document).toEqual(snapshot);
  });
});

describe("part presentation", () => {
  it("toggles a mirror and leaves the document as it was", () => {
    const document = makeDocument("R1");
    const mirrored = applyCanvasAction(document, { type: "mirror", ref: "R1" });
    expect(mirrored.parts[0]?.mirrored).toBe(true);

    const restored = applyCanvasAction(mirrored, { type: "mirror", ref: "R1" });
    expect(restored.parts[0]).not.toHaveProperty("mirrored");
    expect(restored).toEqual(document);

    expect(applyCanvasAction(document, { type: "mirror", ref: "R9" })).toBe(document);
  });

  it("puts the labels on the chosen side and ignores that side being already set", () => {
    const document = makeDocument("R1");
    const below = applyCanvasAction(document, { type: "setLabelSide", ref: "R1", side: "below" });
    expect(below.parts[0]?.labelSide).toBe("below");
    expect(applyCanvasAction(below, { type: "setLabelSide", ref: "R1", side: "below" })).toBe(
      below,
    );
    expect(applyCanvasAction(document, { type: "setLabelSide", ref: "R9", side: "left" })).toBe(
      document,
    );

    const left = applyCanvasAction(document, { type: "setLabelSide", ref: "R1", side: "left" });
    expect(left.parts[0]?.labelSide).toBe("left");
  });

  it("reflects a mirrored symbol's pins inside its own frame", () => {
    const part: DesignPart = {
      ref: "D1",
      value: "1N4148",
      x: 4,
      y: 6,
      symbol: "diode_right",
      pins: symbolPins("diode_right"),
    };
    const flipped = (facing: DesignPart["pins"][number]["facing"]) =>
      facing === "left" ? "right" : facing === "right" ? "left" : facing;

    expect(withMirroredPins(part)).toBe(part);

    const mirrored = withMirroredPins({ ...part, mirrored: true });
    expect(mirrored.pins).toHaveLength(part.pins.length);
    part.pins.forEach((pin, index) => {
      const other = mirrored.pins[index]!;
      expect(other.name).toBe(pin.name);
      expect(pinOffset(mirrored, other).x).toBeCloseTo(-pinOffset(part, pin).x);
      expect(pinOffset(mirrored, other).y).toBeCloseTo(pinOffset(part, pin).y);
      expect(pinFacing(mirrored, other)).toBe(flipped(pinFacing(part, pin)));
    });
  });

  it("reflects a generic box's pins around its centre", () => {
    const part: DesignPart = {
      ref: "U1",
      value: "IC",
      x: -10,
      y: 0,
      symbol: "",
      pins: [
        { name: "1", number: 1, x: -7.5, y: 4, facing: "left" },
        { name: "2", number: 2, x: 7.5, y: -2, facing: "right" },
      ],
    };
    const mirrored = withMirroredPins({ ...part, mirrored: true });
    expect(mirrored.pins.map((pin) => pinOffset(mirrored, pin))).toEqual([
      { x: 7.5, y: 4 },
      { x: -7.5, y: -2 },
    ]);
    expect(pinFacing(mirrored, mirrored.pins[0]!)).toBe("right");
    expect(pinFacing(mirrored, mirrored.pins[1]!)).toBe("left");
  });
});

describe("pin rotation", () => {
  const part: DesignPart = {
    ref: "U1",
    value: "IC",
    x: 10,
    y: 5,
    symbol: "",
    pins: [{ name: "A", number: 1, x: 2, y: 1, facing: "up" }],
  };
  const pin = part.pins[0]!;

  it("turns a pin offset clockwise around the part centre", () => {
    expect(pinPoint(part, pin)).toEqual({ x: 12, y: 6 });
    expect(pinPoint({ ...part, rotation: 90 }, pin)).toEqual({ x: 11, y: 3 });
    expect(pinPoint({ ...part, rotation: 180 }, pin)).toEqual({ x: 8, y: 4 });
    expect(pinPoint({ ...part, rotation: 270 }, pin)).toEqual({ x: 9, y: 7 });
  });

  it("turns the pin's facing with the part", () => {
    expect(pinFacing(part, pin)).toBe("up");
    expect(pinFacing({ ...part, rotation: 90 }, pin)).toBe("right");
    expect(pinFacing({ ...part, rotation: 180 }, pin)).toBe("down");
    expect(pinFacing({ ...part, rotation: 270 }, pin)).toBe("left");
  });
});

describe("canvas history", () => {
  it("round-trips through undo and redo", () => {
    const start = createCanvasHistory(makeDocument("R1"));
    const placed = dispatchCanvas(start, { type: "place", part: makePart("R2", 2, 2) });
    const moved = dispatchCanvas(placed, { type: "move", ref: "R2", x: 8, y: 8 });

    expect(moved.past).toHaveLength(2);
    const undone = undoCanvas(moved);
    expect(undone.present).toBe(placed.present);
    expect(undone.future).toEqual([moved.present]);
    const redone = redoCanvas(undone);
    expect(redone.present).toBe(moved.present);
    expect(redone.future).toEqual([]);
  });

  it("clears the redo stack on a new action", () => {
    const history = dispatchCanvas(
      dispatchCanvas(createCanvasHistory(emptyCanvasDocument()), {
        type: "place",
        part: makePart("R1"),
      }),
      { type: "place", part: makePart("R2", 2, 2) },
    );
    const undone = undoCanvas(history);
    expect(undone.future).toHaveLength(1);

    const branched = dispatchCanvas(undone, { type: "place", part: makePart("R3", 4, 4) });
    expect(branched.future).toEqual([]);
    expect(branched.present.parts.map((part) => part.ref)).toEqual(["R1", "R3"]);
  });

  it("ignores undo at the start and redo at the end", () => {
    const history = createCanvasHistory(emptyCanvasDocument());
    expect(undoCanvas(history)).toBe(history);
    expect(redoCanvas(history)).toBe(history);

    const placed = dispatchCanvas(history, { type: "place", part: makePart("R1") });
    expect(redoCanvas(placed)).toBe(placed);
  });

  it("keeps the history reference when an action changes nothing", () => {
    const history = dispatchCanvas(createCanvasHistory(makeDocument("R1")), {
      type: "move",
      ref: "R1",
      x: 5,
      y: 5,
    });
    expect(dispatchCanvas(history, { type: "move", ref: "R9", x: 1, y: 1 })).toBe(history);
    expect(dispatchCanvas(history, { type: "deletePart", ref: "R9" })).toBe(history);
    expect(dispatchCanvas(history, { type: "deleteWire", index: 3 })).toBe(history);
    expect(dispatchCanvas(history, { type: "connect", from: "R1.1", to: "R1.1" })).toBe(history);
  });

  it("drops the oldest entries past the limit", () => {
    let history = createCanvasHistory(emptyCanvasDocument());
    for (let index = 0; index < CANVAS_HISTORY_LIMIT + 5; index += 1) {
      history = dispatchCanvas(history, { type: "place", part: makePart(`R${index}`) });
    }
    expect(history.past).toHaveLength(CANVAS_HISTORY_LIMIT);

    for (let index = 0; index < CANVAS_HISTORY_LIMIT; index += 1) {
      history = undoCanvas(history);
    }
    expect(history.past).toEqual([]);
    expect(history.present.parts).toHaveLength(5);

    expect(undoCanvas(history)).toBe(history);
  });
});
