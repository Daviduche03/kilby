import {
  CIRCUIT_COMPONENT_CATALOG,
  CIRCUIT_FOOTPRINT_GRAMMAR,
  CIRCUIT_JS_RULES,
  CIRCUIT_NET_RULES,
} from "./circuitCatalog.ts";

/**
 * Model-facing reference for writing a `.kilby` circuit file. Served by the circuit_guide MCP
 * tool and pointed to by the always-on circuit instructions, so a fresh thread needs no project
 * scaffolding or skill installation. Fenced blocks use tildes to keep this a plain template string.
 */
const CIRCUIT_GUIDE = `# Kilby circuit guide

A circuit is one \`.kilby\` file at the workspace root. Each file is one schematic/PCB sheet.
The file contains TSX with a default-exported component. Kilby evaluates and renders it; never
create a project, package.json, tsconfig, or .gitignore, and never install packages or run a build
just to see the diagram.

## Minimal file

~~~tsx
export default () => (
  <board width="30mm" height="20mm">
    <resistor name="R1" resistance="680" footprint="0805" pcbX={-5} schX={-2} schY={0} />
    <led name="LED1" footprint="0805" pcbX={5} schX={2} schY={0} />
    <trace from="R1.2" to="LED1.1" />
    <trace from="R1.1" to="net.VCC" />
    <trace from="LED1.2" to="net.GND" />
  </board>
);
~~~

## Before writing

Call \`component_catalog\` to confirm an element, its props, and its pin names. Call
\`footprint_search\` to find a real footprint and its pin count. Do not guess either.

After every edit, call \`circuit_check\` with the file path. It evaluates the file headlessly and
returns the same errors and warnings the Canvas shows, plus the BOM and placement boxes. Fix the
errors before handing the circuit back.

## Rules

- Give every part an explicit \`footprint\`. Supplier lookups are offline in \`circuit_check\`, so an
  omitted footprint is the most common evaluation failure.
- \`schX\`/\`schY\` place the symbol on the schematic in schematic units (about 10 mm each).
  \`pcbX\`/\`pcbY\` place the footprint on the board in millimetres. Keep every part inside the board.
- Connect pins with \`<trace from="R1.2" to="LED1.1" />\`. Power and ground use \`net.VCC\`,
  \`net.GND\`, \`net.VIN\`, and any other net name; no separate net declaration is required.
- One file is one sheet. Do not add multiple schematic sheets. If you add one
  \`<schematicsheet>\`, put every component on it with \`schSheetName\`.
- Use \`<silkscreentext text="..." pcbX={0} pcbY={0} />\` for board labels.
- Keep names short and unique: \`R1\`, \`C1\`, \`LED1\`, \`J1\`, \`SW1\`, \`U1\`.
- Keep the schematic inside about 31 × 21 schematic units so the default A4 sheet fits. Move
  parts closer instead of switching to ANSI B, which produces a non-default sheet-style warning.
- If the user asks for a change, edit the same \`.kilby\` file. Create a new \`.kilby\` file only for
  a new sheet.

## Write warning-free code

The Canvas lists tscircuit warnings, so prevent them at the source:

- Every \`<trace>\` needs a unique \`name\`. An unnamed trace produces "Source unnamed trace".
- Every \`<chip>\` needs \`pinLabels\` and \`pinAttributes\` for the pins you use. Mark the supply
  pin with \`{ requiresPower: true }\`, the ground pin with \`{ requiresGround: true }\`, and used
  control pins with \`{ mustBeConnected: true }\`. Without any \`pinAttributes\`, tscircuit warns
  that all pins are underspecified and that no power or ground pin is defined.
- \`pinLabels\` and \`pinAttributes\` keys are JavaScript object keys. Quote any label that does
  not start with a letter or underscore: \`{ "1A": { mustBeConnected: true } }\` compiles,
  while \`{ 1A: ... }\` is a syntax error.
- Every part that will be assembled needs \`mpn\` or \`manufacturerPartNumber\`. If it is
  intentionally not assembled, set \`doNotPlace\`. Otherwise tscircuit warns that the supplier
  part cannot be resolved. For a hand-built generic passive with no supplier part, \`mpn="generic"\`
  is accepted by \`circuit_check\` and suppresses the missing-MPN warning; use a real MPN when the
  BOM is going to assembly.
- If you add a \`<schematicsheet>\`, assign \`schSheetName\` to every component on it. A sheet with
  no assigned parts renders blank.

~~~tsx
<chip
  name="U1"
  footprint="dip8"
  mpn="NE555P"
  pinLabels={{ pin1: "GND", pin2: "TRIG", pin3: "OUT", pin8: "VCC" }}
  pinAttributes={{
    GND: { requiresGround: true },
    VCC: { requiresPower: true },
    OUT: { mustBeConnected: true },
  }}
/>
<trace name="vcc_to_r1" from="net.VCC" to="R1.1" />
~~~

## Footprints

${CIRCUIT_FOOTPRINT_GRAMMAR}

## JavaScript

${CIRCUIT_JS_RULES}

## Nets

${CIRCUIT_NET_RULES}

## Common parts

~~~tsx
<resistor name="R1" resistance="680" footprint="0805" />
<resistor name="R2" resistance="10k" footprint="0603" />
<capacitor name="C1" capacitance="100nF" footprint="0603" />
<capacitor name="C2" capacitance="10uF" footprint="0805" />
<inductor name="L1" inductance="10uH" footprint="0805" />
<led name="LED1" footprint="0805" />
<diode name="D1" footprint="sod123" />
<pinheader name="J1" pinCount={2} footprint="pinrow2"
  pinLabels={{ pin1: "VIN", pin2: "GND" }} />
<switch name="SW1" type="spst" footprint="smdpushbutton"
  noConnect={["pin3", "pin4"]} />
<chip name="U1" footprint="soic8" pinCount={8}
  pinLabels={{ pin1: "VCC", pin2: "GND", pin3: "OUT" }} />
~~~

## Loops and arrays

A \`.kilby\` file is ordinary TSX. Declare constants and map over them:

~~~tsx
const leds = Array.from({ length: 24 }, (_, index) => index + 1);

export default () => (
  <board width="60mm" height="40mm">
    {leds.map((index) => (
      <led
        key={index}
        name={\`LED\${index}\`}
        footprint="0805"
        pcbX={-20 + (index % 8) * 6}
        pcbY={-12 + Math.floor(index / 8) * 12}
        schX={-14 + (index % 8) * 4}
        schY={5 - Math.floor(index / 8) * 5}
      />
    ))}
  </board>
);
~~~

## Pin order and polarity

| Element | Pin 1 | Pin 2 | Pin 3 |
| --- | --- | --- | --- |
| resistor, inductor | end | end | - |
| capacitor | positive/anode | negative/cathode | - |
| led, diode | anode (positive) | cathode (negative) | - |
| transistor | collector | base | emitter |
| mosfet | drain | source | gate |
| potentiometer | end | wiper | end |

Pin order is interchangeable only where the component is nonpolarized. Named aliases such as
\`LED1.anode\` and \`LED1.cathode\` work, but prefer \`LED1.pin1\` / \`LED1.pin2\` in traces.

## Check and iterate

~~~json
circuit_check({ "path": "blinker.kilby", "includeBom": true })
~~~

The result has \`ok\`, \`errors\`, \`warnings\`, \`checks\`, \`bom\`, and \`placement\`. Each check has a
\`fix\` hint. Do not open the Canvas just to read warnings; call the tool.

## DIP IC and header

~~~tsx
<chip
  name="U1"
  footprint="dip18"
  pinCount={18}
  mpn="ULN2803APG"
  pinLabels={{ pin1: "IN1", pin2: "IN2", pin9: "GND", pin10: "COM", pin18: "OUT8" }}
  pinAttributes={{ GND: { requiresGround: true }, COM: { requiresPower: true } }}
  noConnect={["pin3", "pin4", "pin5", "pin6", "pin7", "pin8"]}
/>
<pinheader
  name="J1"
  pinCount={4}
  footprint="pinrow4"
  pinLabels={{ pin1: "VCC", pin2: "GND", pin3: "IN1", pin4: "IN2" }}
/>
<trace name="j1_vcc" from="J1.VCC" to="net.VCC" />
<trace name="j1_gnd" from="J1.GND" to="net.GND" />
<trace name="j1_in1" from="J1.IN1" to="U1.IN1" />
~~~

## A complete example

~~~tsx
// 9 V battery, switch, current-limiting resistor, red LED.
export default () => (
  <board width="30mm" height="16mm" name="pocket_led_lamp">
    <pinheader name="J1" pinCount={2} footprint="pinrow2"
      pinLabels={{ pin1: "VIN", pin2: "GND" }}
      pcbX={-10.5} pcbY={0} schX={-6} schY={2} />
    <switch name="SW1" type="spst" footprint="smdpushbutton"
      noConnect={["pin3", "pin4"]}
      pcbX={-4} pcbY={4.5} schX={-2} schY={2} />
    <resistor name="R1" resistance="680" footprint="0805"
      pcbX={3} pcbY={0} schX={2} schY={2} />
    <led name="LED1" footprint="0805"
      pcbX={9.5} pcbY={0} schX={6} schY={2} />
    <trace from="J1.VIN" to="SW1.1" />
    <trace from="SW1.2" to="R1.1" />
    <trace from="R1.2" to="LED1.1" />
    <trace from="LED1.2" to="J1.GND" />
    <silkscreentext text="POCKET LED LAMP" pcbX={0} pcbY={-6} />
  </board>
);
~~~

## PCB placement

- Give every part a \`pcbX\`/\`pcbY\` and keep their courtyards apart. An overlapping
  courtyard stops autorouting for the whole board.
- Do not set \`placementDrcChecksDisabled\` to bypass placement errors. Fix the positions or
  enlarge the board instead.
- If the Checks tab says "Pcb port not connected" for many pins and also says autorouting was
  skipped, fix the first placement error (usually a courtyard overlap). Those port warnings
  normally clear once autorouting runs.
- Give every net a named \`<trace>\`; autorouting only routes the connectivity you declare.

## Schematic layout

- Give every part a \`schX\`/\`schY\`. Without them tscircuit auto-places parts and the drawing
  becomes unreadable.
- Use a grid: two or three rows spaced about 4 schematic units apart, parts about 4 units apart.
- Put power at the top (\`schY\` positive) and ground at the bottom.
- Headers and switches need more room than passives; leave 2 units around them.

## Common mistakes

1. Missing \`footprint\` on a part.
2. \`pcbX\`/\`pcbY\` outside the board, so the part is off the edge.
3. Connecting \`R1.1\` to \`R1.1\` or to a pin that does not exist.
4. Using a pin name that is not in the component's \`pinLabels\` (check \`J1.VIN\` vs \`J1.pin1\`).
5. Adding multi-sheet elements to a single-file circuit.
6. Leaving a trace unnamed, a chip without \`pinAttributes\`, or a placed part without \`mpn\`.
7. Adding a \`<schematicsheet>\` but forgetting \`schSheetName\` on its components, so the sheet is blank.

## Template

~~~tsx
export default () => (
  <board width="40mm" height="30mm">

  </board>
);
~~~

Name the file for the circuit, for example \`blinker.kilby\` or \`power-supply.kilby\`.

## Element catalog

${CIRCUIT_COMPONENT_CATALOG.map(
  (entry) =>
    `- \`<${entry.element}>\`: ${entry.summary} Required: ${entry.requiredProps.join(", ") || "none"}. Pins: ${entry.pins.map((pin) => `${pin.number}=${pin.names.slice(0, 2).join("/")}`).join(", ") || "n/a"}. Footprints: ${entry.footprints}.`,
).join("\n")}
`;

const slug = (title: string) =>
  title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Return the full guide or one \`##\` section; section accepts a title or slug. */
export function circuitGuideSection(section?: string): string {
  if (section === undefined || section.trim() === "") return CIRCUIT_GUIDE;
  const wanted = slug(section);
  const sections = CIRCUIT_GUIDE.split(/\n## /);
  const matches = sections.slice(1).filter((part) => {
    const title = part.slice(0, part.indexOf("\n"));
    const id = slug(title);
    return id === wanted || id.includes(wanted) || wanted.includes(id);
  });
  return matches.length === 0
    ? `No guide section matches "${section}". Sections: ${sections
        .slice(1)
        .map((part) => slug(part.slice(0, part.indexOf("\n"))))
        .join(", ")}.`
    : matches.map((part) => `## ${part}`).join("\n");
}
