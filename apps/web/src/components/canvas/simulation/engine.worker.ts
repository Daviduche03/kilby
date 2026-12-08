import type { DesignPart } from "../sampleCircuit";
import { runOperatingPoint, runTransient } from "./engine";
import type { SimWires } from "./simOverlay.logic";

interface Request {
  readonly id: number;
  readonly method: "operatingPoint" | "transient";
  readonly parts: readonly DesignPart[];
  readonly wires: SimWires;
  readonly supplyVoltage: number | null;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage: (message: unknown) => void;
};

scope.onmessage = (event) => {
  const { id, method, parts, wires, supplyVoltage } = event.data;
  void (async () => {
    try {
      const result =
        method === "transient"
          ? await runTransient(parts, wires, { supplyVoltage })
          : await runOperatingPoint(parts, wires, { supplyVoltage });
      scope.postMessage({ id, result });
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  })();
};
