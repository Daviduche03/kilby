import type { AnyCircuitElement } from "circuit-json";

export interface CircuitCheck {
  readonly id: string;
  readonly type: string;
  readonly severity: "error" | "warning";
  readonly title: string;
  readonly message: string;
  readonly ref: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function titleFor(type: string): string {
  const base = type.replace(/_(?:warning|error)$/, "").replaceAll("_", " ");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** Every warning and error the evaluator put in Circuit JSON, with its component ref when known. */
export function circuitChecks(circuitJson: readonly AnyCircuitElement[]): CircuitCheck[] {
  const refs = new Map<string, string>();
  for (const element of circuitJson) {
    if (!isRecord(element) || element["type"] !== "source_component") continue;
    const id = element["source_component_id"];
    const name = element["name"];
    if (typeof id === "string" && typeof name === "string" && name.trim() !== "") {
      refs.set(id, name.trim());
    }
  }

  const checks: CircuitCheck[] = [];
  circuitJson.forEach((element, index) => {
    if (!isRecord(element)) return;
    const record = element as unknown as Record<string, unknown>;
    const type = typeof record["type"] === "string" ? record["type"] : "";
    const severity = type.endsWith("_error")
      ? "error"
      : type.endsWith("_warning")
        ? "warning"
        : null;
    if (severity === null) return;
    const title = titleFor(type);
    const rawMessage = record["message"];
    const message =
      typeof rawMessage === "string" && rawMessage.trim() !== "" ? rawMessage.trim() : title;
    const sourceId = record["source_component_id"];
    const ref = typeof sourceId === "string" ? (refs.get(sourceId) ?? null) : null;
    checks.push({
      id: `${type}:${ref ?? ""}:${message}:${index}`,
      type,
      severity,
      title,
      message,
      ref,
    });
  });

  return checks.sort(
    (left, right) =>
      (left.severity === right.severity ? 0 : left.severity === "error" ? -1 : 1) ||
      left.title.localeCompare(right.title) ||
      (left.ref ?? "").localeCompare(right.ref ?? ""),
  );
}
