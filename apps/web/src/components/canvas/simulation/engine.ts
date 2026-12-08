import type { ResultType, Simulation } from "eecircuit-engine";

import type { DesignPart } from "../sampleCircuit";
import {
  DEVICE_MODELS,
  extractNetlist,
  type NetlistOptions,
  type DeviceModelName,
  type SimElement,
  type SimNetlist,
} from "./netlist";

/** Voltages are keyed by net name (`"0"`, `"N1"`, …), currents by designator (`"R1"`). */
export interface OperatingPoint {
  nodeVoltages: Record<string, number>;
  elementCurrents: Record<string, number>;
  warnings: string[];
}

/** One wasm instance per page: starting it costs far more than a run, and it serializes requests. */
let enginePromise: Promise<Simulation> | null = null;
let queue: Promise<unknown> = Promise.resolve();

async function getSimulation(): Promise<Simulation> {
  enginePromise ??= (async () => {
    const { Simulation } = await import("eecircuit-engine");
    const simulation = new Simulation();
    await simulation.start();
    return simulation;
  })().catch((error: unknown) => {
    enginePromise = null;
    throw error;
  });
  return enginePromise;
}

/**
 * The engine keeps one deck inside its wasm instance, so runs through `queue` never overlap; a
 * failed run must not poison the next one, hence running on both settle paths.
 */
async function runDeck(deck: string) {
  const run = async () => {
    const simulation = await getSimulation();
    simulation.setNetList(deck);
    const result = await simulation.runSim();
    return { result, errors: simulation.getError(), info: simulation.getInfo() };
  };
  const started = queue.then(run, run);
  queue = started.catch(() => undefined);
  return started;
}

function formatNumber(value: number): string {
  return Number.isFinite(value) ? String(value) : "0";
}

function spiceName(element: SimElement, taken: Set<string>): string {
  const stem = element.ref.replace(/[^A-Za-z0-9]/g, "");
  let name = stem.charAt(0).toUpperCase() === element.kind ? stem : `${element.kind}${stem}`;
  if (name.length === 1) name = `${element.kind}${element.ref}`;
  let index = 2;
  while (taken.has(name.toLowerCase())) {
    name = `${element.kind}${stem}${index}`;
    index += 1;
  }
  taken.add(name.toLowerCase());
  return name;
}

interface Deck {
  text: string;
  bySpiceName: Map<string, SimElement>;
  skipped: string[];
}

type Analysis = { readonly kind: "op" } | { readonly kind: "tran"; step: number; stop: number };

function buildDeck(netlist: SimNetlist, analysis: Analysis): Deck {
  const taken = new Set<string>();
  const bySpiceName = new Map<string, SimElement>();
  const skipped: string[] = [];
  const lines = ["* Kilby simulation deck"];
  const saveDeviceCurrents: string[] = [];
  const models = new Set<DeviceModelName>();

  for (const element of netlist.elements) {
    // A source across a single node is a short with no operating point; ngspice would fail the
    // whole deck, so leave it out and let the user see why.
    if (element.a === element.b && (element.kind === "V" || element.kind === "I")) {
      skipped.push(`${element.ref} connects ${element.a} to itself; skipped.`);
      continue;
    }
    if ((element.kind === "Q" || element.kind === "M") && element.c === undefined) {
      skipped.push(`${element.ref} is missing a third pin; skipped.`);
      continue;
    }
    if (element.kind === "D" || element.kind === "Q" || element.kind === "M") {
      if (element.model === undefined) {
        skipped.push(`${element.ref} has no model card; skipped.`);
        continue;
      }
      models.add(element.model);
    }

    const name = spiceName(element, taken);
    bySpiceName.set(name.toLowerCase(), element);
    switch (element.kind) {
      case "R":
      case "C":
        saveDeviceCurrents.push(`@${name.toLowerCase()}[i]`);
        break;
      case "D":
      case "M":
        saveDeviceCurrents.push(`@${name.toLowerCase()}[id]`);
        break;
      case "Q":
        saveDeviceCurrents.push(`@${name.toLowerCase()}[ic]`);
        break;
      default:
        break;
    }

    const value = formatNumber(element.value);
    switch (element.kind) {
      case "V":
      case "I":
        lines.push(
          analysis.kind === "op"
            ? `${name} ${element.a} ${element.b} dc ${value}`
            : `${name} ${element.a} ${element.b} PWL(0 0 ${formatNumber(analysis.stop / 1000)} ${value})`,
        );
        break;
      case "D":
        lines.push(`${name} ${element.a} ${element.b} ${element.model}`);
        break;
      case "Q":
      case "M":
        lines.push(`${name} ${element.a} ${element.b} ${element.c} ${element.model}`);
        break;
      default:
        lines.push(`${name} ${element.a} ${element.b} ${value}`);
    }
  }

  for (const model of models) {
    const definition = DEVICE_MODELS[model];
    lines.push(`.model ${model} ${definition.device}(${definition.parameters})`);
  }

  // LEDs and diode strings start from zero bias, where the exponential is stiff. Give ngspice's
  // source iteration a little more room and relax the junction minimum so .op converges instead
  // of reporting a singular matrix.
  lines.push(".options gmin=1e-11 itl1=500");

  if (saveDeviceCurrents.length > 0) {
    // `all` keeps the node voltages; the @device[...] entries add currents ngspice omits by default.
    lines.push(`.save all ${saveDeviceCurrents.join(" ")}`);
  }
  lines.push(
    analysis.kind === "op"
      ? ".op"
      : `.tran ${formatNumber(analysis.step)} ${formatNumber(analysis.stop)}`,
    ".end",
  );

  return { text: lines.join("\n"), bySpiceName, skipped };
}

function parseValues(result: ResultType): Map<string, number> {
  const values = new Map<string, number>();
  if (result.dataType !== "real") return values;
  for (const variable of result.data) {
    const value = variable.values[0];
    if (value === undefined || !Number.isFinite(value)) continue;
    values.set(variable.name.trim(), value);
  }
  return values;
}

function readOperatingPoint(
  result: ResultType,
  deck: Deck,
  netlist: SimNetlist,
): { nodeVoltages: Record<string, number>; elementCurrents: Record<string, number> } {
  const nodeVoltages: Record<string, number> = {};
  const elementCurrents: Record<string, number> = {};
  const netByName = new Map(netlist.nets.map((net) => [net.name.toLowerCase(), net]));

  for (const [name, value] of parseValues(result)) {
    const voltage = /^v\((.+)\)$/i.exec(name);
    if (voltage) {
      const label = voltage[1]?.trim() ?? "";
      const net = netByName.get(label.toLowerCase());
      if (net) nodeVoltages[net.name] = value;
      else if (label === "0") nodeVoltages["0"] = 0;
      continue;
    }

    const current = /^i\((?:@)?([^[]+?)(?:\[[a-z]+\])?\)$/i.exec(name);
    if (current) {
      const element = deck.bySpiceName.get((current[1] ?? "").trim().toLowerCase());
      if (element) elementCurrents[element.ref] = value;
    }
  }

  if (netlist.nets.some((net) => net.isGround)) nodeVoltages["0"] = 0;

  for (const element of netlist.elements) {
    if (elementCurrents[element.ref] !== undefined) continue;
    if (element.kind === "C") {
      elementCurrents[element.ref] = 0;
      continue;
    }
    if (element.kind === "I") {
      elementCurrents[element.ref] = element.value;
      continue;
    }
    if (element.kind !== "R" || element.value === 0) continue;
    const a = nodeVoltages[element.a];
    const b = nodeVoltages[element.b];
    if (a === undefined || b === undefined) continue;
    elementCurrents[element.ref] = (a - b) / element.value;
  }

  return { nodeVoltages, elementCurrents };
}

function engineWarnings(errors: readonly string[]): string[] {
  const unique = new Set<string>();
  for (const error of errors) {
    const line = error.trim();
    if (line !== "") unique.add(line);
  }
  return [...unique].slice(0, 5).map((line) => `SPICE: ${line}`);
}

function firstErrorLine(info: string): string {
  const line = info
    .split("\n")
    .map((entry) => entry.trim())
    .find((entry) => entry.toLowerCase().startsWith("error"));
  return line ? ` ${line}` : "";
}

/** Runs a DC operating point, returning empty results and a warning rather than throwing. */
export async function runOperatingPoint(
  parts: readonly DesignPart[],
  wires: ReadonlyArray<readonly [string, string]>,
  options: NetlistOptions = {},
): Promise<OperatingPoint> {
  const netlist = extractNetlist(parts, wires, options);
  const warnings = [...netlist.warnings];

  if (!netlist.nets.some((net) => net.isGround)) {
    return { nodeVoltages: {}, elementCurrents: {}, warnings };
  }
  if (netlist.elements.length === 0) {
    warnings.push("Nothing to simulate: no R, C, L, source or semiconductor parts.");
    return { nodeVoltages: {}, elementCurrents: {}, warnings };
  }

  const deck = buildDeck(netlist, { kind: "op" });
  warnings.push(...deck.skipped);

  try {
    const { result, errors, info } = await runDeck(deck.text);
    warnings.push(...engineWarnings(errors));

    if (result.dataType !== "real" || result.numPoints < 1 || result.data.length === 0) {
      warnings.push(`SPICE returned no operating-point data.${firstErrorLine(info)}`);
      return { nodeVoltages: {}, elementCurrents: {}, warnings };
    }
    if (!result.data.some((variable) => /^v\(/i.test(variable.name.trim()))) {
      warnings.push("SPICE returned no node voltages; the operating point is incomplete.");
      return { nodeVoltages: {}, elementCurrents: {}, warnings };
    }
    return { ...readOperatingPoint(result, deck, netlist), warnings };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    warnings.push(`Simulation failed: ${message.slice(0, 200)}`);
    return { nodeVoltages: {}, elementCurrents: {}, warnings };
  }
}

export interface TransientTrace {
  /** Net name for voltages, `<ref> current` for currents. */
  readonly label: string;
  readonly unit: "V" | "A";
  readonly values: readonly number[];
}

export interface Transient {
  readonly time: readonly number[];
  readonly traces: readonly TransientTrace[];
  readonly warnings: string[];
}

const MAX_TRACES = 6;
const TRANSIENT_POINTS = 240;

/**
 * `.tran` starts from the DC operating point, so `buildDeck` ramps sources from zero instead:
 * capacitors then start empty and charge when the supply comes up. `uic` would start from zero too,
 * but a diode across an empty capacitor makes ngspice's first timestep fail, and an aborted deck
 * never resolves the engine's promise.
 */
function transientWindow(netlist: SimNetlist): { step: number; stop: number } {
  let maxResistance = 0;
  let maxCapacitance = 0;
  for (const element of netlist.elements) {
    if (element.kind === "R") maxResistance = Math.max(maxResistance, Math.abs(element.value));
    if (element.kind === "C") maxCapacitance = Math.max(maxCapacitance, Math.abs(element.value));
  }
  const tau = maxResistance * maxCapacitance;
  const stop = tau > 0 ? Math.min(Math.max(tau * 8, 1e-9), 1) : 1e-3;
  return { step: stop / TRANSIENT_POINTS, stop };
}

type RealResult = Extract<ResultType, { dataType: "real" }>;

function readTransient(
  result: RealResult,
  deck: Deck,
  netlist: SimNetlist,
): { time: number[]; traces: TransientTrace[] } {
  const timeVariable = result.data.find(
    (variable) => variable.type === "time" || variable.name.trim().toLowerCase() === "time",
  );
  const time = timeVariable ? [...timeVariable.values] : [];
  const voltages: TransientTrace[] = [];
  const currents: TransientTrace[] = [];
  const netByName = new Map(netlist.nets.map((net) => [net.name.toLowerCase(), net]));

  for (const variable of result.data) {
    if (variable === timeVariable) continue;
    const name = variable.name.trim();

    const voltage = /^v\((.+)\)$/i.exec(name);
    if (voltage) {
      const net = netByName.get((voltage[1] ?? "").trim().toLowerCase());
      if (!net || net.isGround) continue;
      voltages.push({ label: net.name, unit: "V", values: [...variable.values] });
      continue;
    }

    const current = /^i\((?:@)?([^[]+?)(?:\[[a-z]+\])?\)$/i.exec(name);
    if (current) {
      const element = deck.bySpiceName.get((current[1] ?? "").trim().toLowerCase());
      if (!element) continue;
      currents.push({ label: `${element.ref} current`, unit: "A", values: [...variable.values] });
    }
  }

  return { time, traces: [...voltages, ...currents].slice(0, MAX_TRACES) };
}

/** Runs a transient from zero state, returning empty results and a warning rather than throwing. */
export async function runTransient(
  parts: readonly DesignPart[],
  wires: ReadonlyArray<readonly [string, string]>,
  options: NetlistOptions = {},
): Promise<Transient> {
  const netlist = extractNetlist(parts, wires, options);
  const warnings = [...netlist.warnings];

  if (!netlist.nets.some((net) => net.isGround)) {
    return { time: [], traces: [], warnings };
  }
  if (netlist.elements.length === 0) {
    warnings.push("Nothing to simulate: no R, C, L, source or semiconductor parts.");
    return { time: [], traces: [], warnings };
  }
  if (!netlist.elements.some((element) => element.kind === "V" || element.kind === "I")) {
    // ngspice aborts a source-less deck and the engine never settles, so do not run it at all.
    warnings.push("No voltage or current source: add a battery or source with a value.");
    return { time: [], traces: [], warnings };
  }

  const deck = buildDeck(netlist, { kind: "tran", ...transientWindow(netlist) });
  warnings.push(...deck.skipped);

  try {
    const { result, errors, info } = await runDeck(deck.text);
    warnings.push(...engineWarnings(errors));

    if (result.dataType !== "real" || result.numPoints < 2 || result.data.length === 0) {
      warnings.push(`SPICE returned no transient data.${firstErrorLine(info)}`);
      return { time: [], traces: [], warnings };
    }
    return { ...readTransient(result, deck, netlist), warnings };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    warnings.push(`Simulation failed: ${message.slice(0, 200)}`);
    return { time: [], traces: [], warnings };
  }
}
