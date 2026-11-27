import { circuitChecks, type CircuitCheck } from "@kilby/shared/circuitChecks";

export interface CircuitBomRow {
  readonly refs: readonly string[];
  readonly quantity: number;
  readonly value: string | null;
  readonly footprint: string | null;
  readonly mpn: string | null;
  readonly doNotPlace: boolean;
}

export interface CircuitPlacementComponent {
  readonly ref: string;
  readonly footprint: string | null;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly layer: string | null;
  readonly outsideBoard: boolean;
}

export interface CircuitPlacement {
  readonly board: { readonly width: number; readonly height: number } | null;
  readonly components: readonly CircuitPlacementComponent[];
  readonly overlaps: readonly (readonly [string, string])[];
}

export interface CircuitCheckResult {
  readonly ok: boolean;
  readonly checks: readonly CircuitCheck[];
  readonly errors: readonly CircuitCheck[];
  readonly warnings: readonly CircuitCheck[];
  readonly bom: readonly CircuitBomRow[];
  readonly placement: CircuitPlacement;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringValue = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

const numberValue = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

function displayValue(component: Record<string, unknown>): string | null {
  for (const key of [
    "display_resistance",
    "display_capacitance",
    "display_inductance",
    "symbol_display_value",
    "display_value",
  ]) {
    const value = stringValue(component[key]);
    if (value !== null) return value;
  }
  for (const key of ["resistance", "capacitance", "inductance", "color"]) {
    const value = component[key];
    if (typeof value === "number") return String(value);
    const string = stringValue(value);
    if (string !== null) return string;
  }
  return null;
}

interface Rectangle {
  readonly ref: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly layer: string | null;
}

function overlaps(left: Rectangle, right: Rectangle): boolean {
  return (
    (left.layer === null || right.layer === null || left.layer === right.layer) &&
    Math.abs(left.x - right.x) * 2 < left.width + right.width &&
    Math.abs(left.y - right.y) * 2 < left.height + right.height
  );
}

/** Circuit JSON warnings plus the placement checks the Canvas surfaces. */
export function inspectCircuit(circuitJson: readonly unknown[]): CircuitCheckResult {
  const checks = [...circuitChecks(circuitJson)];
  const components = new Map<string, Record<string, unknown>>();
  const boards = new Map<string, Record<string, unknown>>();
  const footprints = new Map<string, string>();
  const pcbComponents = new Map<string, Record<string, unknown>>();
  const rects = new Map<string, Rectangle>();

  for (const element of circuitJson) {
    if (!isRecord(element)) continue;
    if (element["type"] === "source_component") {
      const id = stringValue(element["source_component_id"]);
      if (id !== null) components.set(id, element);
    } else if (element["type"] === "pcb_board") {
      const id = stringValue(element["pcb_board_id"]);
      if (id !== null) boards.set(id, element);
    } else if (element["type"] === "pcb_component") {
      const id = stringValue(element["pcb_component_id"]);
      if (id !== null) pcbComponents.set(id, element);
    } else if (element["type"] === "cad_component") {
      const sourceId = stringValue(element["source_component_id"]);
      const footprint = stringValue(element["footprinter_string"]);
      if (sourceId !== null && footprint !== null) footprints.set(sourceId, footprint);
    } else if (element["type"] === "pcb_courtyard_rect") {
      const componentId = stringValue(element["pcb_component_id"]);
      const center = element["center"];
      const width = numberValue(element["width"]);
      const height = numberValue(element["height"]);
      if (componentId === null || !isRecord(center) || width === null || height === null) continue;
      const x = numberValue(center["x"]);
      const y = numberValue(center["y"]);
      if (x === null || y === null) continue;
      rects.set(componentId, {
        ref: componentId,
        x,
        y,
        width,
        height,
        layer: stringValue(element["layer"]),
      });
    } else if (element["type"] === "pcb_courtyard_outline") {
      const componentId = stringValue(element["pcb_component_id"]);
      const outline = element["outline"];
      if (componentId === null || !Array.isArray(outline)) continue;
      const points = outline.flatMap((point) =>
        isRecord(point) && numberValue(point["x"]) !== null && numberValue(point["y"]) !== null
          ? [{ x: numberValue(point["x"])!, y: numberValue(point["y"])! }]
          : [],
      );
      if (points.length === 0) continue;
      const minX = Math.min(...points.map((point) => point.x));
      const maxX = Math.max(...points.map((point) => point.x));
      const minY = Math.min(...points.map((point) => point.y));
      const maxY = Math.max(...points.map((point) => point.y));
      rects.set(componentId, {
        ref: componentId,
        x: (minX + maxX) / 2,
        y: (minY + maxY) / 2,
        width: maxX - minX,
        height: maxY - minY,
        layer: stringValue(element["layer"]),
      });
    }
  }

  const board = boards.values().next().value;
  const boardWidth = board ? numberValue(board["width"]) : null;
  const boardHeight = board ? numberValue(board["height"]) : null;
  const boardCenter = board && isRecord(board["center"]) ? board["center"] : null;
  const boardX = boardCenter ? (numberValue(boardCenter["x"]) ?? 0) : 0;
  const boardY = boardCenter ? (numberValue(boardCenter["y"]) ?? 0) : 0;

  const placementComponents: CircuitPlacementComponent[] = [];
  for (const [pcbId, pcb] of pcbComponents) {
    const sourceId = stringValue(pcb["source_component_id"]);
    const ref =
      sourceId === null ? pcbId : (stringValue(components.get(sourceId)?.["name"]) ?? pcbId);
    const center = pcb["center"];
    const x = isRecord(center) ? (numberValue(center["x"]) ?? 0) : 0;
    const y = isRecord(center) ? (numberValue(center["y"]) ?? 0) : 0;
    const rect = rects.get(pcbId);
    const width = rect?.width ?? numberValue(pcb["width"]) ?? 0;
    const height = rect?.height ?? numberValue(pcb["height"]) ?? 0;
    const outsideBoard =
      boardWidth !== null &&
      boardHeight !== null &&
      (Math.abs(x - boardX) + width / 2 > boardWidth / 2 + 0.01 ||
        Math.abs(y - boardY) + height / 2 > boardHeight / 2 + 0.01);
    placementComponents.push({
      ref,
      footprint: sourceId === null ? null : (footprints.get(sourceId) ?? null),
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      width: Number(width.toFixed(2)),
      height: Number(height.toFixed(2)),
      layer: stringValue(pcb["layer"]),
      outsideBoard,
    });
  }

  const overlapPairs: [string, string][] = [];
  const rectList = [...rects.entries()].map(([pcbId, rect]) => ({
    pcbId,
    ...rect,
    ref:
      stringValue(
        components.get(stringValue(pcbComponents.get(pcbId)?.["source_component_id"]) ?? "")?.[
          "name"
        ],
      ) ?? pcbId,
  }));
  for (let leftIndex = 0; leftIndex < rectList.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < rectList.length; rightIndex += 1) {
      const left = rectList[leftIndex]!;
      const right = rectList[rightIndex]!;
      if (!overlaps(left, right)) continue;
      overlapPairs.push([left.ref, right.ref]);
      checks.push({
        id: `pcb_courtyard_overlap:${[left.ref, right.ref].sort().join(":")}`,
        type: "pcb_courtyard_overlap_error",
        severity: "error",
        title: "Pcb courtyard overlap",
        message: `${left.ref} and ${right.ref} have overlapping PCB courtyards.`,
        ref: left.ref,
        fix: "Move one part on the PCB (pcbX/pcbY) or enlarge the board so the courtyards do not overlap.",
      });
    }
  }
  for (const component of placementComponents) {
    if (!component.outsideBoard) continue;
    checks.push({
      id: `pcb_component_outside_board:${component.ref}`,
      type: "pcb_component_outside_board_error",
      severity: "error",
      title: "Pcb component outside board",
      message: `${component.ref} extends past the board edge.`,
      ref: component.ref,
      fix: "Move the part inward or enlarge the board.",
    });
  }

  const bomByKey = new Map<string, CircuitBomRow>();
  for (const [sourceId, component] of components) {
    const ref = stringValue(component["name"]);
    if (ref === null) continue;
    const pcb = [...pcbComponents.values()].find(
      (entry) => stringValue(entry["source_component_id"]) === sourceId,
    );
    const mpn =
      stringValue(component["manufacturer_part_number"]) ?? stringValue(component["mpn"]) ?? null;
    const footprint = footprints.get(sourceId) ?? null;
    const value = displayValue(component);
    const doNotPlace = pcb?.["do_not_place"] === true;
    const key = [mpn ?? "", footprint ?? "", value ?? "", doNotPlace ? "dnp" : ""].join("\u0000");
    const existing = bomByKey.get(key);
    if (existing === undefined) {
      bomByKey.set(key, {
        refs: [ref],
        quantity: 1,
        value,
        footprint,
        mpn,
        doNotPlace,
      });
    } else {
      bomByKey.set(key, {
        ...existing,
        refs: [...existing.refs, ref].sort((left, right) => left.localeCompare(right)),
        quantity: existing.quantity + 1,
      });
    }
  }
  const bom = [...bomByKey.values()].sort((left, right) =>
    left.refs[0]!.localeCompare(right.refs[0]!),
  );

  const sortedChecks = checks.sort(
    (left, right) =>
      (left.severity === right.severity ? 0 : left.severity === "error" ? -1 : 1) ||
      left.title.localeCompare(right.title) ||
      (left.ref ?? "").localeCompare(right.ref ?? ""),
  );
  return {
    ok: sortedChecks.every((check) => check.severity !== "error"),
    checks: sortedChecks,
    errors: sortedChecks.filter((check) => check.severity === "error"),
    warnings: sortedChecks.filter((check) => check.severity === "warning"),
    bom,
    placement: {
      board:
        boardWidth === null || boardHeight === null
          ? null
          : { width: boardWidth, height: boardHeight },
      components: placementComponents.sort((left, right) => left.ref.localeCompare(right.ref)),
      overlaps: overlapPairs,
    },
  };
}
