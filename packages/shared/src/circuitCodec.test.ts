import type { CanvasDocument, CanvasPart } from "@kilby/contracts";
import { describe, expect, it } from "vite-plus/test";

import { canvasDocumentToTscircuitTsx, circuitJsonToCanvasDocument } from "./circuitCodec.ts";
import { symbolPins } from "./canvasSymbols.ts";

const passiveCircuitJson = (
  ref: string,
  symbolName: string,
  center: { readonly x: number; readonly y: number },
  value: string,
  offsets: ReadonlyArray<{ readonly x: number; readonly y: number }>,
): unknown[] => {
  const sourceId = `src_${ref}`;
  const schematicId = `sc_${ref}`;
  const pins = offsets.flatMap((offset, index) => {
    const pin = index + 1;
    return [
      {
        type: "source_port",
        source_port_id: `sp_${ref}_${pin}`,
        source_component_id: sourceId,
        name: String(pin),
        pin_number: pin,
      },
      {
        type: "schematic_port",
        schematic_port_id: `scp_${ref}_${pin}`,
        source_port_id: `sp_${ref}_${pin}`,
        schematic_component_id: schematicId,
        center: { x: center.x + offset.x, y: center.y + offset.y },
      },
    ];
  });
  return [
    {
      type: "source_component",
      source_component_id: sourceId,
      name: ref,
      display_value: value,
    },
    {
      type: "schematic_component",
      schematic_component_id: schematicId,
      source_component_id: sourceId,
      center,
      size: { width: 5, height: 2 },
      symbol_name: symbolName,
      is_box_with_pins: true,
    },
    ...pins,
  ];
};

const resistor: CanvasPart = {
  ref: "R1",
  value: "10 kΩ",
  symbol: "resistor_right",
  x: -12,
  y: 6,
  pins: symbolPins("resistor_right"),
};

const capacitor: CanvasPart = {
  ref: "C1",
  value: "100 nF",
  symbol: "capacitor_right",
  x: 4,
  y: 6,
  pins: symbolPins("capacitor_right"),
};

const document: CanvasDocument = {
  revision: 3,
  parts: [capacitor, resistor],
  wires: [{ from: "R1.2", to: "C1.1" }],
};

describe("canvasDocumentToTscircuitTsx", () => {
  it("emits a board, parts, and traces in a stable order", () => {
    const tsx = canvasDocumentToTscircuitTsx(document);

    expect(tsx.startsWith("export default () => (\n")).toBe(true);
    expect(tsx).toMatch(/<board width="\d+mm" height="\d+mm">/);
    expect(tsx).toContain(
      '<resistor name="R1" resistance="10 kΩ" footprint="0402" schX={-1.2} schY={0.6} />',
    );
    expect(tsx).toContain(
      '<capacitor name="C1" capacitance="100 nF" footprint="0402" schX={0.4} schY={0.6} />',
    );
    expect(tsx).toContain('<trace from="R1.pin2" to="C1.pin1" />');
    expect(tsx.indexOf("<capacitor")).toBeLessThan(tsx.indexOf("<resistor"));
    expect(canvasDocumentToTscircuitTsx(document)).toBe(tsx);
  });

  it("omits or prefixes footprints on request", () => {
    expect(canvasDocumentToTscircuitTsx(document, { footprints: false })).not.toContain(
      "footprint",
    );
    expect(canvasDocumentToTscircuitTsx(document, { footprintPrefix: "generic_" })).toContain(
      'footprint="generic_0402"',
    );
  });

  it("maps ground flags to net traces instead of components", () => {
    const tsx = canvasDocumentToTscircuitTsx({
      revision: 0,
      parts: [
        resistor,
        {
          ref: "GND",
          value: "GND",
          symbol: "ground_down",
          x: 0,
          y: -8,
          pins: symbolPins("ground_down"),
        },
      ],
      wires: [{ from: "R1.1", to: "GND.1" }],
    });

    expect(tsx).toContain('<net name="GND" />');
    expect(tsx).toContain('<trace from="R1.pin1" to="net.GND" />');
    expect(tsx).not.toContain("<chip");
  });

  it("emits a pinheader for one-sided generic pins and a switch for a switch symbol", () => {
    const tsx = canvasDocumentToTscircuitTsx({
      revision: 0,
      parts: [
        {
          ref: "J1",
          value: "",
          symbol: "",
          x: -50,
          y: 0,
          pins: [
            { name: "VIN", number: 1, x: 6.4, y: 1, facing: "right" },
            { name: "GND", number: 2, x: 6.4, y: -1, facing: "right" },
          ],
        },
        {
          ref: "SW1",
          value: "TL3342F160QG",
          symbol: "spst_switch_right",
          x: 0,
          y: 0,
          pins: symbolPins("spst_switch_right"),
        },
      ],
      wires: [],
    });

    expect(tsx).toContain("<pinheader");
    expect(tsx).toContain('pinLabels={{ pin1: "VIN", pin2: "GND" }}');
    expect(tsx).toContain("<switch");
    expect(tsx).toContain('type="spst"');
    expect(tsx).toContain('mpn="TL3342F160QG"');
  });

  it("converts a clockwise Canvas rotation to a counter-clockwise schRotation", () => {
    const tsx = canvasDocumentToTscircuitTsx({
      revision: 0,
      parts: [{ ...resistor, rotation: 90 }],
      wires: [],
    });
    expect(tsx).toContain("schRotation={-90}");
  });
});

describe("circuitJsonToCanvasDocument", () => {
  it("reads a resistor and capacitor back into the same document", () => {
    const circuitJson = [
      ...passiveCircuitJson("R1", "resistor_right", { x: -1.2, y: 0.6 }, "10 kΩ", [
        { x: -0.25, y: 0 },
        { x: 0.25, y: 0 },
      ]),
      ...passiveCircuitJson("C1", "capacitor_right", { x: 0.4, y: 0.6 }, "100 nF", [
        { x: -0.25, y: 0 },
        { x: 0.25, y: 0 },
      ]),
      {
        type: "source_trace",
        source_trace_id: "st_1",
        connected_source_port_ids: ["sp_R1_2", "sp_C1_1"],
        connected_source_net_ids: [],
      },
    ];

    const parsed = circuitJsonToCanvasDocument(circuitJson);

    expect(parsed.revision).toBe(0);
    expect(parsed.parts).toEqual(document.parts);
    expect(parsed.wires).toEqual([{ from: "R1.2", to: "C1.1" }]);
    expect(canvasDocumentToTscircuitTsx(parsed)).toBe(canvasDocumentToTscircuitTsx(document));
  });

  it("prefers a passive's display value over its part number", () => {
    const circuitJson = passiveCircuitJson("R1", "resistor_right", { x: 0, y: 0 }, "", [
      { x: -0.25, y: 0 },
      { x: 0.25, y: 0 },
    ]);
    const source = circuitJson[0] as Record<string, unknown>;
    source["manufacturer_part_number"] = "RC0805FR-074K7L";
    source["resistance"] = 4700;
    source["display_resistance"] = "4.7kΩ";

    const parsed = circuitJsonToCanvasDocument(circuitJson);

    expect(parsed.parts[0]?.value).toBe("4.7kΩ");
  });

  it("keeps net labels as ground symbols wired to their pin", () => {
    const parsed = circuitJsonToCanvasDocument([
      ...passiveCircuitJson("J1", "", { x: 0, y: 0 }, "", [
        { x: 6.4, y: 1 },
        { x: 6.4, y: -1 },
      ]),
      {
        type: "source_net",
        source_net_id: "net_gnd",
        name: "GND",
        is_ground: true,
        member_source_group_ids: [],
      },
      {
        type: "schematic_net_label",
        schematic_net_label_id: "net_label_0",
        text: "GND",
        source_net_id: "net_gnd",
        anchor_position: { x: 6.4, y: -1 },
        center: { x: 6.4, y: -1 },
        symbol_name: "rail_down",
      },
    ]);

    const ground = parsed.parts.find((part) => part.symbol === "rail_down");
    expect(ground?.value).toBe("GND");
    expect(parsed.wires).toContainEqual({ from: "J1.2", to: `${ground!.ref}.1` });
  });

  it("tolerates junk elements and falls back to a generic box", () => {
    const circuitJson = [
      null,
      42,
      { type: "unknown_element", payload: {} },
      { type: "schematic_component", schematic_component_id: "sc_orphan" },
      ...passiveCircuitJson("R1", "resistor_right", { x: 0, y: 0 }, "4.7k", [
        { x: -0.25, y: 0 },
        { x: 0.25, y: 0 },
      ]),
      {
        type: "source_component",
        source_component_id: "src_U1",
        name: "U1",
        manufacturer_part_number: "TPS62130",
      },
      {
        type: "schematic_component",
        schematic_component_id: "sc_U1",
        source_component_id: "src_U1",
        center: { x: 1, y: -0.4 },
        size: { width: 1.5, height: 1.6 },
        is_box_with_pins: true,
      },
      {
        type: "source_port",
        source_port_id: "sp_U1_VIN",
        source_component_id: "src_U1",
        name: "VIN",
        pin_number: 1,
      },
      {
        type: "source_port",
        source_port_id: "sp_U1_GND",
        source_component_id: "src_U1",
        name: "GND",
        pin_number: 5,
      },
      {
        type: "schematic_port",
        schematic_port_id: "scp_U1_VIN",
        source_port_id: "sp_U1_VIN",
        schematic_component_id: "sc_U1",
        center: { x: 0.25, y: -0.4 },
        facing_direction: "left",
      },
      {
        type: "schematic_port",
        schematic_port_id: "scp_U1_GND",
        source_port_id: "sp_U1_GND",
        schematic_component_id: "sc_U1",
        center: { x: 1, y: -1.2 },
        facing_direction: "down",
      },
      {
        type: "source_trace",
        source_trace_id: "st_1",
        connected_source_port_ids: ["sp_R1_1", "sp_U1_VIN"],
        connected_source_net_ids: [],
      },
      {
        type: "source_trace",
        source_trace_id: "st_unknown",
        connected_source_port_ids: ["sp_missing", "sp_U1_GND"],
        connected_source_net_ids: [],
      },
    ];

    const parsed = circuitJsonToCanvasDocument(circuitJson);

    expect(parsed.parts.map((part) => part.ref)).toEqual(["R1", "U1"]);
    expect(parsed.parts[0]).toMatchObject({
      ref: "R1",
      value: "4.7k",
      symbol: "resistor_right",
      x: 0,
      y: 0,
    });
    expect(parsed.parts[1]!.symbol).toBe("");
    expect(parsed.parts[1]!.value).toBe("TPS62130");
    expect(parsed.parts[1]!.x).toBe(10);
    expect(parsed.parts[1]!.y).toBe(-4);
    expect(parsed.parts[1]!.sizeMm).toBeCloseTo(16 / 2.2, 6);
    expect(parsed.parts[1]!.pins).toEqual([
      { name: "VIN", number: 1, x: -7.5, y: 0, facing: "left" },
      { name: "GND", number: 5, x: 0, y: -8, facing: "down" },
    ]);
    expect(parsed.wires).toEqual([{ from: "R1.1", to: "U1.VIN" }]);

    const emitted = canvasDocumentToTscircuitTsx(parsed);
    expect(emitted).toContain("<chip");
    expect(emitted).toContain('manufacturerPartNumber="TPS62130"');
    expect(emitted).toContain('pinLabels={{ pin1: "VIN", pin5: "GND" }}');
    expect(emitted).toContain('<trace from="R1.pin1" to="U1.VIN" />');
  });

  it("infers a library symbol's rotation from its port positions", () => {
    const parsed = circuitJsonToCanvasDocument(
      passiveCircuitJson("R1", "resistor_right", { x: 0, y: 0 }, "1k", [
        { x: 0, y: 2.8 },
        { x: 0, y: -2.8 },
      ]),
    );

    expect(parsed.parts[0]!.rotation).toBe(90);
    expect(parsed.parts[0]!.pins.map((pin) => pin.name)).toEqual(["1", "2"]);
  });
});
