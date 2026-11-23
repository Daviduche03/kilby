import type { AnyCircuitElement } from "circuit-json";
import { describe, expect, it } from "vite-plus/test";

import { parseKicadPcb, parseKicadSch, toCircuitJson, toCircuitJsonResult } from "../src/index.ts";
import { readFixture } from "./helpers.ts";

const schematic = parseKicadSch(readFixture("three-components.kicad_sch"));
const board = parseKicadPcb(readFixture("two-components.kicad_pcb"));
const design = toCircuitJsonResult({ schematic, board });

function ofType<T extends AnyCircuitElement["type"]>(
  elements: readonly AnyCircuitElement[],
  type: T,
): Extract<AnyCircuitElement, { type: T }>[] {
  return elements.filter((element): element is Extract<AnyCircuitElement, { type: T }> => {
    return element.type === type;
  });
}

describe("toCircuitJson", () => {
  it("merges schematic symbols and board footprints into source components", () => {
    const components = ofType(design.circuitJson, "source_component");

    expect(components.map((component) => component.name)).toEqual(["R1", "C1", "R2"]);
    expect(components[0]).toMatchObject({
      ftype: "simple_chip",
      display_value: "10k",
      manufacturer_part_number: "RC0805FR-0710KL",
    });
    expect(components[2]?.manufacturer_part_number).toBeUndefined();
  });

  it("maps symbols to schematic components in Circuit JSON's y-up frame", () => {
    const components = ofType(design.circuitJson, "schematic_component");

    expect(components[0]).toMatchObject({
      schematic_component_id: "schematic_component_R1",
      center: { x: 127, y: -60.96 },
      symbol_display_value: "10k",
      is_box_with_pins: false,
      metadata: { kicad_symbol: { symbolName: "Device:R" } },
    });
    expect(components[0]?.size.width).toBeCloseTo(2.032);
    expect(components[1]?.size.width).toBeCloseTo(4.064);
  });

  it("maps wires to schematic traces and attaches junctions", () => {
    const traces = ofType(design.circuitJson, "schematic_trace");

    expect(traces).toHaveLength(5);
    expect(traces[0]?.edges).toEqual([{ from: { x: 127, y: -64.77 }, to: { x: 127, y: -67.31 } }]);
    expect(traces[0]?.junctions).toEqual([{ x: 127, y: -66.04 }]);
    expect(traces[1]?.junctions).toEqual([{ x: 127, y: -66.04 }]);
    expect(traces[2]?.junctions).toEqual([]);
  });

  it("maps labels and board nets to deduplicated source nets and ports", () => {
    expect(
      ofType(design.circuitJson, "source_net")
        .map((net) => net.name)
        .sort(),
    ).toEqual(["GND", "VCC", "VOUT"]);

    const ports = ofType(design.circuitJson, "source_port");
    expect(ports).toHaveLength(4);
    expect(ports.filter((port) => port.name === "GND")).toHaveLength(2);
    expect(ports[0]?.subcircuit_connectivity_map_key).toBe("source_net_VOUT");

    const labels = ofType(design.circuitJson, "schematic_net_label");
    expect(labels.map((label) => [label.text, label.anchor_side])).toEqual([
      ["VOUT", "left"],
      ["GND", "top"],
      ["VCC", "bottom"],
      ["GND", "right"],
    ]);
  });

  it("maps Edge.Cuts to a board and footprints to pcb components", () => {
    const boards = ofType(design.circuitJson, "pcb_board");
    expect(boards).toHaveLength(1);
    expect(boards[0]).toMatchObject({
      center: { x: 105, y: -100 },
      width: 20,
      height: 10,
      num_layers: 2,
      thickness: 1.6,
      material: "fr4",
    });

    const components = ofType(design.circuitJson, "pcb_component");
    expect(components.map((component) => component.source_component_id)).toEqual([
      "source_component_R1",
      "source_component_C1",
    ]);
    expect(components[0]).toMatchObject({
      center: { x: 100, y: -100 },
      layer: "top",
      rotation: 90,
      metadata: { kicad_footprint: { footprintName: "Resistor_SMD:R_0805_2012Metric" } },
    });
    expect(components[0]?.width).toBeCloseTo(1.8);
    expect(components[0]?.height).toBeCloseTo(3.2);
    expect(components[1]).toMatchObject({ layer: "bottom", rotation: 0 });
  });

  it("keeps a component without a footprint on the schematic only", () => {
    const pcbComponents = ofType(design.circuitJson, "pcb_component");

    expect(
      pcbComponents.some((component) => component.source_component_id === "source_component_R2"),
    ).toBe(false);
    expect(
      ofType(design.circuitJson, "schematic_component").some(
        (component) => component.source_component_id === "source_component_R2",
      ),
    ).toBe(true);
  });

  it("imports a board without a schematic", () => {
    const circuitJson = toCircuitJson({ board });

    expect(ofType(circuitJson, "source_component").map((component) => component.name)).toEqual([
      "R1",
      "C1",
    ]);
    expect(ofType(circuitJson, "pcb_board")).toHaveLength(1);
    expect(ofType(circuitJson, "schematic_component")).toHaveLength(0);
  });

  it("omits the board and explains why when Edge.Cuts is missing", () => {
    const bare = parseKicadPcb(`(kicad_pcb (version 20240108) (generator pcbnew)
      (layers (0 "F.Cu" signal) (31 "B.Cu" signal))
      (footprint "Test:Part" (layer "F.Cu") (at 0 0)
        (property "Reference" "U9" (at 0 0) (layer "F.SilkS") (effects (font (size 1 1))))
        (pad "1" smd rect (at 0 0) (size 1 1) (layers "F.Cu"))))`);
    const result = toCircuitJsonResult({ board: bare });

    expect(ofType(result.circuitJson, "pcb_board")).toHaveLength(0);
    expect(ofType(result.circuitJson, "pcb_component")).toHaveLength(1);
    expect(result.diagnostics).toContain("pcb_board omitted: the board has no Edge.Cuts outline");
  });

  it("returns nothing for empty input", () => {
    expect(toCircuitJson({})).toEqual([]);
  });
});
