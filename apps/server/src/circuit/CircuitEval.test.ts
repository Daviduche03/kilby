import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";

import { evaluateCircuitSource, searchFootprints } from "@kilby/circuit-eval";

it.effect("finds parametric footprints with pin counts", () =>
  Effect.gen(function* () {
    const dip = yield* Effect.promise(() => searchFootprints("dip18"));
    assert.equal(dip[0]?.name, "dip18");
    assert.equal(dip[0]?.pinCount, 18);
    const led = yield* Effect.promise(() => searchFootprints("led0805"));
    assert.equal(led[0]?.name, "led0805");
    assert.equal(led[0]?.pinCount, 2);
  }),
);

it.effect("names the saved sheet in syntax errors", () =>
  Effect.gen(function* () {
    const error = yield* Effect.promise(() =>
      evaluateCircuitSource(
        `const broken = { 1A: 1 };\nexport default () => (<board width="20mm" height="20mm" />);`,
        "circuit.tsx",
        "sequencer.kilby",
      ).then(
        () => null,
        (cause: unknown) => cause,
      ),
    );
    assert.instanceOf(error, Error);
    assert.include((error as Error).message, '"sequencer.kilby"');
    assert.notInclude((error as Error).message, "circuit.tsx");
  }),
);

it.effect("reports design-rule faults alongside the circuit", () =>
  Effect.gen(function* () {
    const result = yield* Effect.promise(() =>
      evaluateCircuitSource(
        `export default () => (
          <board width="20mm" height="20mm">
            <resistor name="R1" resistance="1k" footprint="0805" pcbX={60} pcbY={0} />
          </board>
        );`,
      ),
    );
    assert.isTrue(
      result.circuitJson.some(
        (element) =>
          (element as { type?: string }).type === "pcb_component_outside_board_error",
      ),
    );
  }),
);

it.effect("evaluates a circuit without a project", () =>
  Effect.gen(function* () {
    const result = yield* Effect.promise(() =>
      evaluateCircuitSource(
        `export default () => (
          <board width="20mm" height="20mm">
            <resistor name="R1" resistance="1k" footprint="0805" pcbX={0} pcbY={0} schX={0} schY={0} />
          </board>
        );`,
      ),
    );
    assert.isTrue(
      result.circuitJson.some(
        (element) =>
          typeof element === "object" &&
          element !== null &&
          (element as { type?: string }).type === "source_component",
      ),
    );
  }),
);
