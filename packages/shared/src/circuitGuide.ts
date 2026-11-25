/**
 * Model-facing reference for writing a `.kilby` circuit file. Served by the circuit_guide MCP
 * tool and pointed to by the always-on circuit instructions, so a fresh thread needs no project
 * scaffolding or skill installation. Fenced blocks use tildes to keep this a plain template string.
 */
export const CIRCUIT_GUIDE = `# Kilby circuit guide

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

## Rules

- Give every part an explicit \`footprint\`. Supplier lookups are offline, so an omitted footprint
  is the most common evaluation failure.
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
- Every part that will be assembled needs \`mpn\` or \`manufacturerPartNumber\`. If it is
  intentionally not assembled, set \`doNotPlace\`. Otherwise tscircuit warns that the supplier
  part cannot be resolved.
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
`;
