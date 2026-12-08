export interface CircuitCheck {
  readonly id: string;
  readonly type: string;
  readonly severity: "error" | "warning";
  readonly title: string;
  readonly message: string;
  readonly ref: string | null;
  readonly fix: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function fixFor(type: string): string | null {
  if (type.startsWith("schematic_sheet_styling")) {
    return "Use the default A4 sheet and keep the schematic within about 31 × 21 units; ANSI B is a non-default style.";
  }
  if (type.startsWith("schematic_component_extends_outside")) {
    return "Move the schematic parts closer together or use a larger sheet; A4 fits about 31 × 21 schematic units.";
  }
  if (type.startsWith("pcb_courtyard_overlap")) {
    return "Move one part on the PCB (pcbX/pcbY) or enlarge the board so the courtyards do not overlap.";
  }
  if (type.startsWith("pcb_autorouting")) {
    return "Fix the PCB placement error first; autorouting is skipped while placement fails. Do not disable placement checks.";
  }
  if (type.startsWith("pcb_port_not_connected")) {
    return "Usually follows skipped autorouting. Fix the placement error above, then check this pin's trace and net.";
  }
  if (type.includes("placement") && type.endsWith("_error")) {
    return "Move the parts apart on the PCB or enlarge the board, then rerun autorouting.";
  }
  switch (type) {
    case "schematic_missing_sheet_warning":
      return "Add a <schematicsheet> and put every component on it with schSheetName.";
    case "source_component_pins_underspecified_warning":
      return "Add pinAttributes to the chip for the pins you use.";
    case "source_no_power_pin_defined_warning":
      return "Mark the supply pin with { requiresPower: true }.";
    case "source_no_ground_pin_defined_warning":
      return "Mark the ground pin with { requiresGround: true }.";
    case "source_missing_manufacturer_part_number_warning":
      return "Add mpn or manufacturerPartNumber, or set doNotPlace.";
    case "source_unnamed_trace":
      return "Give the trace a unique name prop.";
    case "source_pin_missing_trace_warning":
      return "Connect the pin with a named trace, or mark it noConnect if it is intentionally unused.";
    case "source_part_not_found_warning":
      return "Use a real mpn/manufacturerPartNumber that the supplier resolves, or mark the part doNotPlace.";
    case "pcb_port_not_connected_error":
      return "Add a named trace from this pin to its net, or fix the placement error that skipped autorouting.";
    case "supplier_footprint_mismatch_warning":
      return "Use the supplier footprint or a footprint the supplier carries.";
    default:
      return null;
  }
}

function titleFor(type: string): string {
  if (type === "pcb_drc_unavailable_warning") return "Design checks unavailable";
  const base = type.replace(/_(?:warning|error)$/, "").replaceAll("_", " ");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** Every warning and error the evaluator put in Circuit JSON, with its component ref when known. */
export function circuitChecks(circuitJson: readonly unknown[]): CircuitCheck[] {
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
      fix: fixFor(type),
    });
  });

  return checks.sort(
    (left, right) =>
      (left.severity === right.severity ? 0 : left.severity === "error" ? -1 : 1) ||
      left.title.localeCompare(right.title) ||
      (left.ref ?? "").localeCompare(right.ref ?? ""),
  );
}
