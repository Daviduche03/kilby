import type { AnyCircuitElement } from "circuit-json";

export interface CircuitEvaluation {
  readonly circuitJson: readonly AnyCircuitElement[];
}

/** Extra packages accepted by many bare sizes but missing from the base footprint list. */
const PARAMETRIC_EXAMPLES: Readonly<Record<string, readonly string[]>> = {
  bga: ["bga16", "bga64"],
  dfn: ["dfn8", "dfn10"],
  dip: ["dip8", "dip14", "dip16", "dip18", "dip20", "dip28", "dip40"],
  lcc: ["lcc16", "lcc32"],
  lga: ["lga16", "lga24"],
  lqfp: ["lqfp32", "lqfp44", "lqfp64"],
  mlp: ["mlp8", "mlp16"],
  msop: ["msop8", "msop10"],
  pinrow: ["pinrow2", "pinrow4", "pinrow6", "pinrow8", "pinrow2_female", "pinrow4_female"],
  qfn: ["qfn16", "qfn24", "qfn32", "qfn48"],
  qfp: ["qfp32", "qfp44", "qfp64"],
  quad: ["quad16", "quad32"],
  smdpinheader: ["smdpinheader2", "smdpinheader4", "smdpinheader6"],
  soic: ["soic8", "soic14", "soic16"],
  son: ["son8", "son10"],
  sop8: ["sop8"],
  sot: ["sot23", "sot223", "sot323", "sot363"],
  ssop: ["ssop16", "ssop20", "ssop28"],
  tqfp: ["tqfp32", "tqfp44", "tqfp64"],
  tssop: ["tssop8", "tssop16", "tssop20", "tssop28"],
  vson: ["vson8", "vson10"],
  wson: ["wson8"],
};

export interface FootprintInfo {
  readonly name: string;
  readonly kind: "sized" | "package" | "connector" | "fixed";
  readonly pinCount: number | null;
  readonly widthMm: number | null;
  readonly heightMm: number | null;
  readonly valid: boolean;
  readonly examples?: readonly string[];
  readonly error?: string;
}

interface FootprinterModule {
  readonly getFootprintNames: () => string[];
  readonly getFootprintNamesByType: () => {
    readonly passiveFootprintNames: readonly string[];
    readonly normalFootprintNames: readonly string[];
  };
  readonly getFootprintSizes: () => readonly {
    readonly imperial: string;
    readonly metric: string;
  }[];
  readonly string: (definition: string) => {
    readonly circuitJson: () => readonly {
      readonly type?: string;
      readonly x?: number;
      readonly y?: number;
      readonly width?: number;
      readonly height?: number;
      readonly rect_pad_width?: number;
      readonly rect_pad_height?: number;
      readonly outer_diameter?: number;
      readonly center?: { readonly x: number; readonly y: number };
      readonly outline?: readonly { readonly x: number; readonly y: number }[];
    }[];
  };
}

let footprinterModule: Promise<FootprinterModule> | null = null;
const footprinter = () => {
  footprinterModule ??= import("@tscircuit/footprinter").then(
    (module) => module as unknown as FootprinterModule,
  );
  return footprinterModule;
};

const footprintInfoCache = new Map<string, FootprintInfo>();

function measure(
  entries: ReturnType<FootprinterModule["string"]>["circuitJson"] extends () => infer T ? T : never,
) {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  const add = (x: number, y: number, width: number, height: number) => {
    minX = Math.min(minX, x - width / 2);
    maxX = Math.max(maxX, x + width / 2);
    minY = Math.min(minY, y - height / 2);
    maxY = Math.max(maxY, y + height / 2);
  };
  let pinCount = 0;
  for (const entry of entries) {
    if (entry.type === "pcb_smtpad") {
      pinCount += 1;
      add(entry.x ?? 0, entry.y ?? 0, entry.width ?? 0, entry.height ?? 0);
    } else if (entry.type === "pcb_plated_hole") {
      pinCount += 1;
      const size = Math.max(
        entry.rect_pad_width ?? entry.outer_diameter ?? 0,
        entry.rect_pad_height ?? entry.outer_diameter ?? 0,
      );
      add(entry.x ?? 0, entry.y ?? 0, size, size);
    } else if (entry.type === "pcb_courtyard_rect" && entry.center) {
      add(entry.center.x, entry.center.y, entry.width ?? 0, entry.height ?? 0);
    } else if (entry.type === "pcb_courtyard_outline") {
      for (const point of entry.outline ?? []) add(point.x, point.y, 0, 0);
    }
  }
  return {
    pinCount: pinCount === 0 ? null : pinCount,
    widthMm: Number.isFinite(minX) ? Number((maxX - minX).toFixed(2)) : null,
    heightMm: Number.isFinite(minY) ? Number((maxY - minY).toFixed(2)) : null,
  };
}

async function inspectFootprint(name: string, kind: FootprintInfo["kind"]): Promise<FootprintInfo> {
  const cached = footprintInfoCache.get(name);
  if (cached !== undefined) return cached;
  let info: FootprintInfo;
  try {
    const { string } = await footprinter();
    const measured = measure(string(name).circuitJson());
    info = { name, kind, valid: true, ...measured };
  } catch (error) {
    info = {
      name,
      kind,
      valid: false,
      pinCount: null,
      widthMm: null,
      heightMm: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  footprintInfoCache.set(name, info);
  return info;
}

/** Footprint names, parameters, pin counts, and courtyard sizes from the actual footprinter. */
export async function searchFootprints(
  query: string,
  limit = 40,
): Promise<readonly FootprintInfo[]> {
  const normalized = query.trim().toLowerCase();
  const fp = await footprinter();
  const { passiveFootprintNames, normalFootprintNames } = fp.getFootprintNamesByType();
  const sizes = fp.getFootprintSizes();
  const candidates = new Map<string, FootprintInfo["kind"]>();

  for (const size of sizes) {
    candidates.set(size.imperial, "sized");
    candidates.set(size.metric, "sized");
    for (const family of passiveFootprintNames) {
      candidates.set(`${family}${size.imperial}`, "sized");
    }
  }
  for (const name of normalFootprintNames) {
    const examples = PARAMETRIC_EXAMPLES[name];
    if (examples === undefined) {
      candidates.set(
        name,
        name.startsWith("pinrow") || name.includes("header") ? "connector" : "fixed",
      );
    } else {
      for (const example of examples) candidates.set(example, "package");
    }
  }
  for (const name of fp.getFootprintNames()) {
    if (!candidates.has(name)) candidates.set(name, "fixed");
  }

  const filtered = [...candidates].filter(([name, kind]) => {
    if (normalized.length === 0) return true;
    if (name.toLowerCase().includes(normalized)) return true;
    return kind === "sized" && normalized.match(/^\d{4,5}$/) !== null;
  });
  const infos = await Promise.all(
    filtered
      .slice(0, Math.max(limit * 4, limit))
      .map(([name, kind]) => inspectFootprint(name, kind)),
  );
  return infos
    .sort((left, right) => {
      const leftExact = left.name === normalized ? 0 : 1;
      const rightExact = right.name === normalized ? 0 : 1;
      return leftExact - rightExact || left.name.localeCompare(right.name);
    })
    .slice(0, limit);
}

/**
 * Board faults belong in the json, not in a viewer: the Checks tab and `circuit_check` both read
 * error elements from it, so a missing trace or a clearance violation is invisible without this.
 * A failed run reports itself, because silently clean looks exactly like a good board.
 */
async function withDesignRuleChecks(
  circuitJson: readonly AnyCircuitElement[],
): Promise<readonly AnyCircuitElement[]> {
  if (!circuitJson.some((element) => element.type === "pcb_board")) return circuitJson;
  try {
    const { runAllChecks } = await import("@tscircuit/checks");
    return [...circuitJson, ...(await runAllChecks([...circuitJson]))];
  } catch (error) {
    console.warn("Design rule checks failed.", error);
    return [
      ...circuitJson,
      {
        type: "pcb_drc_unavailable_warning",
        message: `Design checks could not run: ${
          error instanceof Error ? error.message : String(error)
        }`,
      } as unknown as AnyCircuitElement,
    ];
  }
}

/** Evaluate one source file. Keeps supplier lookup offline so diagnostics are deterministic. */
export async function evaluateCircuitSource(
  source: string,
  filename = "circuit.tsx",
  displayFilename = filename,
): Promise<CircuitEvaluation> {
  const { CircuitRunner, getPlatformConfig } = await import("@tscircuit/eval");
  const { partsEngine: _partsEngine, ...platformConfig } = getPlatformConfig();
  const platform = { ...platformConfig, partsEngineDisabled: true };
  const runner = new CircuitRunner({ platform });
  try {
    await runner.executeWithFsMap({
      fsMap: { [filename]: source },
      mainComponentPath: filename,
    });
    await runner.renderUntilSettled();
    return { circuitJson: await withDesignRuleChecks(await runner.getCircuitJson()) };
  } catch (error) {
    // The runner reports its virtual TSX path; show the sheet the user actually saved.
    if (displayFilename === filename || !(error instanceof Error)) throw error;
    const message = error.message.split(filename).join(displayFilename);
    throw error instanceof SyntaxError ? new SyntaxError(message) : new Error(message);
  }
}
