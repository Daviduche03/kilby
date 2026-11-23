import { describe, expect, it } from "vite-plus/test";

import { canvasFeedBends, EMPTY_CANVAS_FEED, foldCanvasFeed, type CanvasFeed } from "./canvasFeed";

const part = {
  ref: "R1",
  value: "10 kΩ",
  symbol: "resistor_right",
  x: 0,
  y: 0,
  pins: [
    { name: "1", number: 1, x: -0.47, y: 0.04, facing: "left" as const },
    { name: "2", number: 2, x: 0.47, y: 0.04, facing: "right" as const },
  ],
};

describe("foldCanvasFeed", () => {
  it("keeps a snapshot as the base of a new generation", () => {
    const feed = foldCanvasFeed(EMPTY_CANVAS_FEED, {
      type: "snapshot",
      document: { revision: 2, parts: [part], wires: [] },
    });
    expect(feed).toMatchObject({
      generation: 1,
      base: { revision: 2, parts: [part] },
      operations: [],
    });
  });

  it("accumulates operations so a coalesced render replays every one", () => {
    const base = foldCanvasFeed(EMPTY_CANVAS_FEED, {
      type: "snapshot",
      document: { revision: 0, parts: [], wires: [] },
    });
    const first = foldCanvasFeed(base, {
      type: "operations",
      revision: 1,
      operations: [{ type: "add", part }],
    });
    const second = foldCanvasFeed(first, {
      type: "operations",
      revision: 2,
      operations: [{ type: "connect", from: "R1.2", to: "R1.1" }],
    });
    expect(second.operations.map((operation) => operation.type)).toEqual(["add", "connect"]);
    expect(second.base.revision).toBe(0);
  });

  it("starts a new generation on reconnect and drops old operations", () => {
    const base = foldCanvasFeed(EMPTY_CANVAS_FEED, {
      type: "snapshot",
      document: { revision: 1, parts: [part], wires: [] },
    });
    const withOperation = foldCanvasFeed(base, {
      type: "operations",
      revision: 2,
      operations: [{ type: "connect", from: "R1.1", to: "R1.2" }],
    });
    const reconnected = foldCanvasFeed(withOperation, {
      type: "snapshot",
      document: { revision: 2, parts: [part], wires: [{ from: "R1.1", to: "R1.2" }] },
    });
    expect(reconnected.generation).toBe(2);
    expect(reconnected.operations).toEqual([]);
  });
});

describe("canvasFeedBends", () => {
  const wired = (operations: CanvasFeed["operations"]): CanvasFeed => ({
    generation: 1,
    base: {
      revision: 1,
      parts: [part],
      wires: [{ from: "R1.1", to: "C1.2", bend: { x: 1, y: 2 } }],
    },
    operations,
  });

  it("keeps the latest waypoint however the pair was written", () => {
    const feed = wired([{ type: "connect", from: "C1.2", to: "R1.1", bend: { x: 3, y: 4 } }]);
    expect(canvasFeedBends(feed)).toEqual({ "C1.2|R1.1": { x: 3, y: 4 } });
  });

  it("drops a waypoint when the wire is disconnected", () => {
    expect(canvasFeedBends(wired([{ type: "disconnect", from: "C1.2", to: "R1.1" }]))).toEqual({});
  });

  it("drops every waypoint when the sheet is cleared", () => {
    expect(canvasFeedBends(wired([{ type: "clear" }]))).toEqual({});
  });
});
