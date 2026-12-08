export interface CircuitCatalogPin {
  readonly number: number;
  readonly names: readonly string[];
  readonly polarity?: "positive" | "negative" | "wiper" | "interchangeable";
}

export interface CircuitCatalogEntry {
  readonly element: string;
  readonly summary: string;
  readonly requiredProps: readonly string[];
  readonly commonProps: readonly string[];
  readonly pins: readonly CircuitCatalogPin[];
  readonly footprints: string;
  readonly example: string;
}

/**
 * Model-facing element reference for `.kilby` files. Kept hand-curated because the
 * generated prop schemas contain the full layout surface and bury the model in noise.
 */
export const CIRCUIT_COMPONENT_CATALOG: readonly CircuitCatalogEntry[] = [
  {
    element: "resistor",
    summary: "Two-terminal resistor. Pin order is interchangeable.",
    requiredProps: ["resistance"],
    commonProps: ["footprint", "tolerance", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [
      { number: 1, names: ["pin1", "left"], polarity: "interchangeable" },
      { number: 2, names: ["pin2", "right"], polarity: "interchangeable" },
    ],
    footprints: "0805, 0603, 0402, res0805, or any passive imperial size",
    example: '<resistor name="R1" resistance="10k" footprint="0805" />',
  },
  {
    element: "capacitor",
    summary:
      "Two-terminal capacitor. Ceramic parts are nonpolarized; electrolytic parts use anode/cathode.",
    requiredProps: ["capacitance"],
    commonProps: ["footprint", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [
      { number: 1, names: ["pin1", "left", "anode", "pos"], polarity: "positive" },
      { number: 2, names: ["pin2", "right", "cathode", "neg"], polarity: "negative" },
    ],
    footprints: "0603, 0805, cap0603, radial (electrolytic)",
    example: '<capacitor name="C1" capacitance="100nF" footprint="0603" />',
  },
  {
    element: "inductor",
    summary: "Two-terminal inductor.",
    requiredProps: ["inductance"],
    commonProps: ["footprint", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [
      { number: 1, names: ["pin1", "left"], polarity: "interchangeable" },
      { number: 2, names: ["pin2", "right"], polarity: "interchangeable" },
    ],
    footprints: "0805, 0603, 1206",
    example: '<inductor name="L1" inductance="10uH" footprint="0805" />',
  },
  {
    element: "led",
    summary:
      "Light-emitting diode. Pin 1 is the anode (positive), pin 2 is the cathode (negative).",
    requiredProps: [],
    commonProps: ["footprint", "color", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [
      { number: 1, names: ["pin1", "left", "anode", "pos"], polarity: "positive" },
      { number: 2, names: ["pin2", "right", "cathode", "neg"], polarity: "negative" },
    ],
    footprints:
      "0805, 0603, 0402, led0805. Through-hole 3 mm/5 mm are not available; use an SMD LED.",
    example: '<led name="LED1" footprint="0805" color="red" />',
  },
  {
    element: "diode",
    summary: "Rectifier or signal diode. Pin 1 is the anode, pin 2 is the cathode.",
    requiredProps: [],
    commonProps: ["footprint", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [
      { number: 1, names: ["pin1", "left", "anode", "pos"], polarity: "positive" },
      { number: 2, names: ["pin2", "right", "cathode", "neg"], polarity: "negative" },
    ],
    footprints: "sod123, sod323, sod80, sma, smb, smc",
    example: '<diode name="D1" footprint="sod123" mpn="1N4007W" />',
  },
  {
    element: "chip",
    summary: "Generic IC. Provide pinCount, pinLabels, and pinAttributes for the pins you use.",
    requiredProps: ["pinCount", "footprint"],
    commonProps: ["pinLabels", "pinAttributes", "noConnect", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [{ number: 1, names: ["pin1", "pin2", "..."], polarity: "interchangeable" }],
    footprints: "dip8, soic8, tssop16, qfn16, qfp32, or another package with pinCount pins",
    example:
      '<chip name="U1" footprint="dip8" pinCount={8} mpn="NE555P" pinLabels={{ pin1: "GND", pin2: "TRIG", pin3: "OUT", pin8: "VCC" }} />',
  },
  {
    element: "pinheader",
    summary: "Through-hole or SMD header. `pinrowN` defaults to male; add _female for a socket.",
    requiredProps: ["pinCount", "footprint"],
    commonProps: ["pinLabels", "noConnect", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [{ number: 1, names: ["pin1", "pin2", "..."], polarity: "interchangeable" }],
    footprints: "pinrow2, pinrow4, pinrow2_female, smdpinheader4",
    example:
      '<pinheader name="J1" pinCount={2} footprint="pinrow2" pinLabels={{ pin1: "VIN", pin2: "GND" }} />',
  },
  {
    element: "switch",
    summary: "Mechanical switch. Use `type` to pick poles and throws, and noConnect unused pins.",
    requiredProps: ["type", "footprint"],
    commonProps: ["pinLabels", "noConnect", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [{ number: 1, names: ["pin1", "pin2", "..."], polarity: "interchangeable" }],
    footprints: "smdpushbutton, pushbutton, smdslideswitch",
    example:
      '<switch name="SW1" type="spst" footprint="smdpushbutton" noConnect={["pin3", "pin4"]} />',
  },
  {
    element: "potentiometer",
    summary: "Three-terminal variable resistor. Pin 1 and pin 3 are the ends; pin 2 is the wiper.",
    requiredProps: ["maxResistance", "footprint"],
    commonProps: ["pinVariant", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [
      { number: 1, names: ["pin1"], polarity: "interchangeable" },
      { number: 2, names: ["pin2"], polarity: "wiper" },
      { number: 3, names: ["pin3"], polarity: "interchangeable" },
    ],
    footprints: "potentiometer (3 pins by default)",
    example:
      '<potentiometer name="RV1" maxResistance="10k" footprint="potentiometer" pinVariant="three_pin" />',
  },
  {
    element: "transistor",
    summary: "BJT. Pin 1 collector, pin 2 base, pin 3 emitter.",
    requiredProps: ["footprint"],
    commonProps: ["type", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [
      { number: 1, names: ["pin1", "collector"], polarity: "interchangeable" },
      { number: 2, names: ["pin2", "base"], polarity: "interchangeable" },
      { number: 3, names: ["pin3", "emitter"], polarity: "interchangeable" },
    ],
    footprints: "sot23, to92, sot223",
    example: '<transistor name="Q1" footprint="sot23" mpn="2N3904" />',
  },
  {
    element: "mosfet",
    summary: "N- or P-channel MOSFET. Pin 1 drain, pin 2 source, pin 3 gate.",
    requiredProps: ["footprint"],
    commonProps: ["channelType", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [
      { number: 1, names: ["pin1", "drain"], polarity: "interchangeable" },
      { number: 2, names: ["pin2", "source"], polarity: "interchangeable" },
      { number: 3, names: ["pin3", "gate"], polarity: "interchangeable" },
    ],
    footprints: "sot23, sot223, to220",
    example: '<mosfet name="Q1" footprint="sot23" channelType="n" mpn="AO3400A" />',
  },
  {
    element: "battery",
    summary: "Battery symbol. Pin 1 is positive, pin 2 is negative.",
    requiredProps: ["footprint"],
    commonProps: ["capacity", "mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [
      { number: 1, names: ["pin1", "positive", "pos"], polarity: "positive" },
      { number: 2, names: ["pin2", "negative", "neg"], polarity: "negative" },
    ],
    footprints: "pinrow2 or another battery-holder footprint; `battery` is not a footprinter name",
    example: '<battery name="BT1" footprint="battery" capacity="9V" />',
  },
  {
    element: "crystal",
    summary: "Two-pin crystal. Pin order is interchangeable.",
    requiredProps: ["frequency", "footprint"],
    commonProps: ["mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [
      { number: 1, names: ["pin1"], polarity: "interchangeable" },
      { number: 2, names: ["pin2"], polarity: "interchangeable" },
    ],
    footprints: "hc49, crystal",
    example: '<crystal name="Y1" frequency="16MHz" footprint="hc49" />',
  },
  {
    element: "fuse",
    summary: "Two-terminal fuse.",
    requiredProps: ["currentRating", "footprint"],
    commonProps: ["mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [
      { number: 1, names: ["pin1"], polarity: "interchangeable" },
      { number: 2, names: ["pin2"], polarity: "interchangeable" },
    ],
    footprints: "0603, 0805, 1206",
    example: '<fuse name="F1" currentRating="500mA" footprint="0603" />',
  },
  {
    element: "testpoint",
    summary: "Single-pad test point.",
    requiredProps: ["footprint"],
    commonProps: ["mpn", "pcbX", "pcbY", "schX", "schY"],
    pins: [{ number: 1, names: ["pin1"], polarity: "interchangeable" }],
    footprints: "pad, smtpad",
    example: '<testpoint name="TP1" footprint="pad" pcbX={0} pcbY={0} />',
  },
  {
    element: "trace",
    summary: "Connect two pins or pins to nets. Give every trace a unique name.",
    requiredProps: ["from", "to"],
    commonProps: ["name", "thickness", "layer"],
    pins: [],
    footprints: "n/a",
    example: '<trace name="r1_to_led" from="R1.2" to="LED1.1" />',
  },
  {
    element: "netlabel",
    summary: "Attach a visible net name to a pin or wire.",
    requiredProps: ["net", "from"],
    commonProps: ["name", "schX", "schY"],
    pins: [],
    footprints: "n/a",
    example: '<netlabel net="VCC" from="R1.1" />',
  },
  {
    element: "via",
    summary: "Plated via between copper layers.",
    requiredProps: ["from", "to"],
    commonProps: ["holeDiameter", "outerDiameter", "name"],
    pins: [],
    footprints: "n/a",
    example: '<via from="net.VCC" to="net.VCC" pcbX={0} pcbY={0} />',
  },
  {
    element: "silkscreentext",
    summary: "Text on the PCB silkscreen.",
    requiredProps: ["text"],
    commonProps: ["pcbX", "pcbY", "fontSize", "layer"],
    pins: [],
    footprints: "n/a",
    example: '<silkscreentext text="POWER" pcbX={0} pcbY={-8} />',
  },
  {
    element: "schematicsheet",
    summary: "One A4 schematic sheet. Every component needs schSheetName when this is present.",
    requiredProps: [],
    commonProps: ["name", "displayName", "sheetSize"],
    pins: [],
    footprints: "n/a",
    example: '<schematicsheet name="Main" displayName="Main" sheetSize="A4" />',
  },
  {
    element: "board",
    summary: "The board outline. Width and height are millimetres.",
    requiredProps: ["width", "height"],
    commonProps: ["name", "layers"],
    pins: [],
    footprints: "n/a",
    example: '<board width="40mm" height="30mm" name="main" />',
  },
];

export const CIRCUIT_FOOTPRINT_GRAMMAR = `# Footprint strings

Bare imperial sizes pick the element's default family: \`0402\`, \`0603\`, \`0805\`, \`1206\`, \`1210\`, \`1812\`, \`2010\`, \`2512\`. Metric sizes (\`1005\`, \`1608\`, \`2012\`) also work.

Passives can be qualified as \`res0805\`, \`cap0603\`, \`led0805\`, or \`diode0603\`. Modifiers such as \`_nonpolarized\` follow the size.

Parametric packages append the pin count: \`dip8\`, \`dip18\`, \`soic8\`, \`tssop16\`, \`qfn16\`, \`qfp32\`, \`sot23\`, \`pinrow2\`, \`smdpinheader4\`. Headers add \`_male\` or \`_female\`; \`pinrowN\` defaults to male. Common fixed names include \`sod123\`, \`sod323\`, \`sma\`, \`smb\`, \`smc\`, \`to92\`, \`to220\`, \`radial\`, \`potentiometer\`, \`pushbutton\`, \`smdpushbutton\`, \`smdslideswitch\`, and \`crystal\`.

Through-hole 3 mm/5 mm LEDs are not in footprinter. Use an SMD LED (\`0805\`, \`0603\`) instead.

\`footprint_search\` returns the valid names, pin counts, and sizes without reading the bundle.`;

export const CIRCUIT_JS_RULES = `# JavaScript in a .kilby file

A \`.kilby\` file is a normal TSX module evaluated by tscircuit. You can use:

- constants and arrays declared outside the component;
- \`{items.map((item) => <led key={item.id} ... />)}\`;
- local helper components and fragments;
- template literals for names and nets.

Keep the default export a component returning one \`<board>\`. Do not import packages or read files. Loops are preferred for repeated LEDs, resistor arrays, and connectors.`;

export const CIRCUIT_NET_RULES = `# Nets and connectivity

\`net.VCC\`, \`net.GND\`, and any \`net.<NAME>\` create a named net without a declaration. The name after \`net.\` is case-sensitive. Use \`VCC\`, \`GND\`, \`VIN\`, \`3V3\`, \`CLK\`, and similar names; they are independent from component names such as \`C5\`.

A trace may connect pin to pin (\`R1.2\` to \`LED1.1\`) or a pin to a net (\`R1.1\` to \`net.VCC\`). The same net name joins every trace that mentions it. GND is not automatically connected to every ground pin: give each ground pin a trace to \`net.GND\` (or to a common pin). Every trace needs a unique \`name\`.`;

export function searchCircuitCatalog(query: string): readonly CircuitCatalogEntry[] {
  const normalized = query.trim().toLowerCase();
  if (normalized.length === 0) return CIRCUIT_COMPONENT_CATALOG;
  return CIRCUIT_COMPONENT_CATALOG.filter((entry) =>
    [entry.element, entry.summary, entry.footprints, entry.example]
      .join(" ")
      .toLowerCase()
      .includes(normalized),
  );
}
