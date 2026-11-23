import type { AnyCircuitElement } from "circuit-json";

export interface PartsEngineLike {
  findPart: (params: {
    sourceComponent: unknown;
    footprinterString?: string;
  }) => Promise<Record<string, string[]>> | Record<string, string[]>;
  fetchPartAvailability?: (params: unknown) => Promise<unknown> | unknown;
  fetchPartCircuitJson?: (params: unknown) => Promise<unknown> | unknown;
}

export function getPlatformConfig(overrides?: { partsEngine?: PartsEngineLike }): {
  partsEngine: PartsEngineLike;
  [key: string]: unknown;
};

export interface CircuitRunnerOptions {
  platform?: Record<string, unknown>;
}

export class CircuitRunner {
  constructor(options?: CircuitRunnerOptions);
  executeWithFsMap(options: {
    fsMap: Record<string, string>;
    mainComponentPath: string;
  }): Promise<void>;
  renderUntilSettled(): Promise<void>;
  getCircuitJson(): Promise<AnyCircuitElement[]>;
}
