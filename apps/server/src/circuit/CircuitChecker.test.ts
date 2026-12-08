import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { inspectCircuit } from "./CircuitChecker.ts";

const component = (id: string, name: string) => ({
  type: "source_component",
  source_component_id: id,
  name,
  ftype: "simple_resistor",
  manufacturer_part_number: "RC0805-10K",
  display_resistance: "10kΩ",
});
const pcb = (id: string, source: string, x: number, y: number) => ({
  type: "pcb_component",
  pcb_component_id: id,
  source_component_id: source,
  center: { x, y },
  width: 3.36,
  height: 1.9,
  layer: "top",
});
const courtyard = (pcbId: string, x: number, y: number) => ({
  type: "pcb_courtyard_rect",
  pcb_component_id: pcbId,
  center: { x, y },
  width: 3.36,
  height: 1.9,
  layer: "top",
});

it.effect("groups the BOM by part and reports courtyard overlaps", () =>
  Effect.sync(() => {
    const result = inspectCircuit([
      component("source_component_0", "R1"),
      component("source_component_1", "R2"),
      pcb("pcb_component_0", "source_component_0", -0.5, 0),
      pcb("pcb_component_1", "source_component_1", 0.5, 0),
      courtyard("pcb_component_0", -0.5, 0),
      courtyard("pcb_component_1", 0.5, 0),
      {
        type: "pcb_board",
        pcb_board_id: "pcb_board_0",
        center: { x: 0, y: 0 },
        width: 30,
        height: 20,
      },
    ]);

    assert.deepEqual(result.bom, [
      {
        refs: ["R1", "R2"],
        quantity: 2,
        value: "10kΩ",
        footprint: null,
        mpn: "RC0805-10K",
        doNotPlace: false,
      },
    ]);
    assert.deepEqual(result.placement.overlaps, [["R1", "R2"]]);
    assert.isFalse(result.ok);
  }),
);

it.effect("reads courtyard outlines for overlapping packages", () =>
  Effect.sync(() => {
    const result = inspectCircuit([
      component("source_component_0", "U1"),
      component("source_component_1", "U2"),
      pcb("pcb_component_0", "source_component_0", 0, 0),
      pcb("pcb_component_1", "source_component_1", 2, 0),
      {
        type: "pcb_courtyard_outline",
        pcb_component_id: "pcb_component_0",
        layer: "top",
        outline: [
          { x: -5, y: -3 },
          { x: 5, y: -3 },
          { x: 5, y: 3 },
          { x: -5, y: 3 },
        ],
      },
      {
        type: "pcb_courtyard_outline",
        pcb_component_id: "pcb_component_1",
        layer: "top",
        outline: [
          { x: -2, y: -3 },
          { x: 6, y: -3 },
          { x: 6, y: 3 },
          { x: -2, y: 3 },
        ],
      },
      {
        type: "pcb_board",
        pcb_board_id: "pcb_board_0",
        center: { x: 0, y: 0 },
        width: 30,
        height: 20,
      },
    ]);
    assert.deepEqual(result.placement.overlaps, [["U1", "U2"]]);
  }),
);

it.effect("reports a component outside the board", () =>
  Effect.sync(() => {
    const result = inspectCircuit([
      component("source_component_0", "R1"),
      pcb("pcb_component_0", "source_component_0", 30, 0),
      courtyard("pcb_component_0", 30, 0),
      {
        type: "pcb_board",
        pcb_board_id: "pcb_board_0",
        center: { x: 0, y: 0 },
        width: 30,
        height: 20,
      },
    ]);
    assert.isTrue(result.placement.components[0]?.outsideBoard);
    assert.isTrue(
      result.errors.some((check) => check.type === "pcb_component_outside_board_error"),
    );
  }),
);
