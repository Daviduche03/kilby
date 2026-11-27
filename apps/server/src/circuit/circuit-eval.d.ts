declare module "@kilby/circuit-eval" {
  export interface FootprintInfo {
    readonly name: string;
    readonly kind: "sized" | "package" | "connector" | "fixed";
    readonly pinCount: number | null;
    readonly widthMm: number | null;
    readonly heightMm: number | null;
    readonly valid: boolean;
    readonly error?: string;
  }

  export function searchFootprints(
    query: string,
    limit?: number,
  ): Promise<readonly FootprintInfo[]>;

  export function evaluateCircuitSource(
    source: string,
    filename?: string,
    displayFilename?: string,
  ): Promise<{ readonly circuitJson: readonly unknown[] }>;
}
