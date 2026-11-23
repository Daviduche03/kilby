import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { msg, useGT, useMessages } from "gt-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import {
  Activity,
  Box,
  CircuitBoard,
  Maximize2,
  PanelLeft,
  ShieldCheck,
  Table2,
  Waypoints,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import { cn } from "~/lib/utils";
import { useRenderedAppearance } from "~/hooks/useTheme";
import { observeResize } from "~/lib/observeResize";
import { CANVAS_SAMPLE_DESIGN } from "./canvasDesign";
import { buildCircuitJson, partSize, symbolPins } from "./sampleCircuit";
import { nextDesignator, symbolMeta } from "./symbolMeta";
import { runOperatingPoint, type OperatingPoint } from "./simulation/engine";
import {
  applyCanvasAction,
  createCanvasHistory,
  dispatchCanvas,
  emptyCanvasDocument,
  redoCanvas,
  undoCanvas,
  type CanvasAction,
  type CanvasDocument,
  type CanvasHistory,
} from "./canvasDocument";
import {
  activateSheet,
  activeDocument,
  addSheet,
  createSheets,
  removeSheet,
  renameSheet,
  updateActiveDocument,
  type CanvasSheet,
  type CanvasSheets,
} from "./sheets/canvasSheets";
import { useCanvasPlayback } from "./useCanvasPlayback";
import { useCanvasFeed } from "~/state/canvas";
import { canvasFeedBends } from "~/state/canvasFeed";
import { canvasToPx } from "@t3tools/shared/canvasLayout";
import { SymbolLibrary } from "./SymbolLibrary";
import {
  CANVAS_FIT,
  CANVAS_SHEET_BOUNDS,
  CanvasStage,
  fitCanvasView,
  zoomAt,
  type CanvasBounds,
  type CanvasView,
} from "./CanvasStage";
import { ComponentList } from "./ComponentList";
import { CanvasInspector } from "./CanvasInspector";
import { CanvasSchematicView } from "./CanvasSchematicView";
import { CanvasBoardView } from "./CanvasBoardView";
import { CanvasWavesView } from "./CanvasWavesView";
import { CanvasChecksView } from "./CanvasChecksView";
import { CanvasBomView } from "./CanvasBomView";

const VIEWS = ["schematic", "board", "3d", "waves", "checks", "bom"] as const;
type CanvasViewName = (typeof VIEWS)[number];

const TABS = [
  { id: "schematic", label: msg("Schematic"), icon: Waypoints, badge: null },
  { id: "board", label: msg("Board"), icon: CircuitBoard, badge: "top" },
  { id: "3d", label: msg("3D"), icon: Box, badge: null },
  { id: "waves", label: msg("Waves"), icon: Activity, badge: "4" },
  { id: "checks", label: msg("Checks"), icon: ShieldCheck, badge: "1" },
  { id: "bom", label: msg("BOM"), icon: Table2, badge: "8" },
] as const;

/** Views that show the design itself, so the stage, the part list and the selection apply. */
const SPATIAL_VIEWS: ReadonlySet<CanvasViewName> = new Set(["schematic", "board", "3d"]);

const Canvas3dView = lazy(() =>
  import("./Canvas3dView").then((module) => ({ default: module.Canvas3dView })),
);

/** A design's sheets and one undo stack per sheet, so switching sheets keeps both. */
interface CanvasWorkspace {
  readonly sheets: CanvasSheets;
  readonly histories: Record<string, CanvasHistory>;
}

function createWorkspace(): CanvasWorkspace {
  const document = emptyCanvasDocument();
  const sheets = createSheets(document);
  return { sheets, histories: { [sheets.activeId]: createCanvasHistory(document) } };
}

/** The active sheet's history, rebuilt from its document if the two ever drift apart. */
function activeHistory(workspace: CanvasWorkspace): CanvasHistory {
  return (
    workspace.histories[workspace.sheets.activeId] ??
    createCanvasHistory(activeDocument(workspace.sheets))
  );
}

/** Runs one edit against the active sheet's history and writes the result to that sheet. */
function editActiveSheet(
  workspace: CanvasWorkspace,
  edit: (history: CanvasHistory) => CanvasHistory,
): CanvasWorkspace {
  const id = workspace.sheets.activeId;
  const history = activeHistory(workspace);
  const next = edit(history);
  if (next === history) return workspace;
  return {
    sheets: updateActiveDocument(workspace.sheets, next.present),
    histories: { ...workspace.histories, [id]: next },
  };
}

/** A user edit: it lands in the undo stack, and a no-op leaves the workspace untouched. */
function dispatchActiveSheet(workspace: CanvasWorkspace, action: CanvasAction): CanvasWorkspace {
  return editActiveSheet(workspace, (history) => dispatchCanvas(history, action));
}

/**
 * An agent operation: it changes the active sheet without adding undo steps the user never took.
 * The reset a new feed generation starts with replaces the stack instead.
 */
function applyToActiveSheet(workspace: CanvasWorkspace, action: CanvasAction): CanvasWorkspace {
  return editActiveSheet(workspace, (history) => {
    const present = applyCanvasAction(history.present, action);
    return present === history.present ? history : { ...history, present };
  });
}

function resetActiveSheet(workspace: CanvasWorkspace, document: CanvasDocument): CanvasWorkspace {
  return {
    sheets: updateActiveDocument(workspace.sheets, document),
    histories: {
      ...workspace.histories,
      [workspace.sheets.activeId]: createCanvasHistory(document),
    },
  };
}

function activateWorkspaceSheet(workspace: CanvasWorkspace, id: string): CanvasWorkspace {
  const sheets = activateSheet(workspace.sheets, id);
  if (sheets === workspace.sheets) return workspace;
  if (workspace.histories[id] !== undefined) return { ...workspace, sheets };
  return {
    sheets,
    histories: { ...workspace.histories, [id]: createCanvasHistory(activeDocument(sheets)) },
  };
}

function addWorkspaceSheet(workspace: CanvasWorkspace, name: string): CanvasWorkspace {
  const sheets = addSheet(workspace.sheets, name);
  return {
    sheets,
    histories: {
      ...workspace.histories,
      [sheets.activeId]: createCanvasHistory(activeDocument(sheets)),
    },
  };
}

function removeWorkspaceSheet(workspace: CanvasWorkspace, id: string): CanvasWorkspace {
  const sheets = removeSheet(workspace.sheets, id);
  if (sheets === workspace.sheets) return workspace;
  const histories = Object.fromEntries(
    Object.entries(workspace.histories).filter(([key]) => key !== id),
  );
  return { sheets, histories };
}

function renameWorkspaceSheet(
  workspace: CanvasWorkspace,
  id: string,
  name: string,
): CanvasWorkspace {
  const sheets = renameSheet(workspace.sheets, id, name);
  return sheets === workspace.sheets ? workspace : { ...workspace, sheets };
}

export function CanvasPanel(props: { visible: boolean; threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const messages = useMessages();
  const [view, setView] = useState<CanvasViewName>("schematic");
  const [stage, setStage] = useState<CanvasView>(CANVAS_FIT);
  const [selectedRefs, setSelectedRefs] = useState<readonly string[]>([]);
  // The inspector edits one part; the canvas can select many.
  const selectedRef = selectedRefs.length === 1 ? selectedRefs[0]! : null;
  const [listOpen, setListOpen] = useState(true);
  const [sidebar, setSidebar] = useState<"parts" | "library">("parts");
  const [workspace, setWorkspace] = useState(createWorkspace);
  const sheetList = workspace.sheets.sheets;
  const activeSheetId = workspace.sheets.activeId;
  const { parts, wires } = activeDocument(workspace.sheets);
  const selectedPart = parts.find((part) => part.ref === selectedRef) ?? null;
  const selectPart = (ref: string | null, additive = false) => {
    setSelectedRefs((current) => {
      if (ref === null) return [];
      if (!additive) return [ref];
      return current.includes(ref) ? current.filter((entry) => entry !== ref) : [...current, ref];
    });
  };
  const [pendingPin, setPendingPin] = useState<string | null>(null);
  const [selectedWire, setSelectedWire] = useState<number | null>(null);
  const [operatingPoint, setOperatingPoint] = useState<OperatingPoint | null>(null);
  const [running, setRunning] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(176);
  // A document swap (another sheet, another agent drawing) drops what only described the old one.
  const resetCanvasState = () => {
    setSelectedRefs([]);
    setSelectedWire(null);
    setPendingPin(null);
    setOperatingPoint(null);
  };
  const circuitJson = buildCircuitJson(parts, wires);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const appearance = useRenderedAppearance();
  const design = CANVAS_SAMPLE_DESIGN;
  const canvasFeed = useCanvasFeed(props.threadRef);
  // The feed stores waypoints in millimetres; the view routes in sheet pixels.
  const canvasBends = Object.fromEntries(
    Object.entries(canvasFeed === null ? {} : canvasFeedBends(canvasFeed)).map(([key, bend]) => [
      key,
      { x: canvasToPx.x(bend.x), y: canvasToPx.y(bend.y) },
    ]),
  );
  const dispatchAction = (action: CanvasAction) =>
    setWorkspace((current) => dispatchActiveSheet(current, action));
  const { drawingParts, drawingWires } = useCanvasPlayback({
    feed: canvasFeed,
    onApply: (action) => setWorkspace((current) => applyToActiveSheet(current, action)),
    onReset: (document) => {
      setWorkspace((current) => resetActiveSheet(current, document));
      resetCanvasState();
    },
  });

  const spatial = SPATIAL_VIEWS.has(view);
  const designFittedRef = useRef(false);
  const userAdjustedViewRef = useRef(false);

  const designBounds = (): CanvasBounds => {
    if (parts.length === 0) return CANVAS_SHEET_BOUNDS;
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const part of parts) {
      const half = partSize(part) / 2;
      minX = Math.min(minX, part.x - half);
      maxX = Math.max(maxX, part.x + half);
      minY = Math.min(minY, part.y - half);
      maxY = Math.max(maxY, part.y + half);
    }
    return { minX, maxX, minY, maxY };
  };

  const fitToPanel = () => {
    const viewport = stageRef.current?.getBoundingClientRect();
    if (!viewport || viewport.width === 0 || viewport.height === 0) return;
    userAdjustedViewRef.current = false;
    setStage(fitCanvasView(designBounds(), viewport.width, viewport.height));
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fits the first layout and follows panel resizes until the user pans or zooms
  useEffect(() => {
    const element = stageRef.current;
    if (element === null) return;
    const stop = observeResize(element, () => {
      if (!userAdjustedViewRef.current) fitToPanel();
    });
    fitToPanel();
    return stop;
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- fitToPanel reads the live stage and current parts through refs
  }, []);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fits the first design once, so a new agent drawing is not left off-screen
  useEffect(() => {
    if (parts.length === 0) {
      designFittedRef.current = false;
      return;
    }
    if (designFittedRef.current) return;
    designFittedRef.current = true;
    fitToPanel();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- only the first non-empty design should fit, not every later part
  }, [parts.length]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- binds document history to the platform undo shortcut
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      setWorkspace((current) =>
        editActiveSheet(current, (history) =>
          event.shiftKey ? redoCanvas(history) : undoCanvas(history),
        ),
      );
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const runSimulation = () => {
    setRunning(true);
    void runOperatingPoint(parts, wires)
      .then(setOperatingPoint)
      .finally(() => setRunning(false));
  };

  const deleteSelection = () => {
    if (selectedWire !== null) {
      dispatchAction({ type: "deleteWire", index: selectedWire });
      setSelectedWire(null);
      return;
    }
    if (selectedRefs.length > 0) {
      const refs = selectedRefs;
      setWorkspace((current) =>
        refs.reduce(
          (state, ref) => dispatchActiveSheet(state, { type: "deletePart", ref }),
          current,
        ),
      );
      setSelectedRefs([]);
    }
  };

  const handlePinClick = (key: string) => {
    // Never call setState from inside another state updater: React re-invokes updaters, so a
    // toggle there runs twice and a new wire deletes itself the moment it is created.
    if (pendingPin === null) {
      setPendingPin(key);
      return;
    }
    if (pendingPin === key) {
      setPendingPin(null);
      return;
    }
    const from = pendingPin;
    dispatchAction({ type: "connect", from, to: key });
    setPendingPin(null);
  };

  const placeSymbol = (symbolName: string, atX = 0, atY = 0) => {
    setWorkspace((current) => {
      const taken = new Set(activeDocument(current.sheets).parts.map((part) => part.ref));
      const meta = symbolMeta(symbolName);
      return dispatchActiveSheet(current, {
        type: "place",
        part: {
          ref: nextDesignator(symbolName, taken),
          value: meta.value,
          x: Math.round(atX * 2) / 2,
          y: Math.round(atY * 2) / 2,
          symbol: symbolName,
          pins: symbolPins(symbolName),
        },
      });
    });
  };

  const showSheet = (id: string) => {
    if (id === activeSheetId) return;
    setWorkspace((current) => activateWorkspaceSheet(current, id));
    resetCanvasState();
  };

  const addSheetAndShow = () => {
    setWorkspace((current) => addWorkspaceSheet(current, ""));
    resetCanvasState();
  };

  const removeSheetFromCanvas = (sheet: CanvasSheet) => {
    if (sheet.id === activeSheetId) resetCanvasState();
    setWorkspace((current) => removeWorkspaceSheet(current, sheet.id));
  };

  const renameSheetWithPrompt = (sheet: CanvasSheet) => {
    const name = window.prompt(gt("Rename sheet"), sheet.name);
    if (name === null) return;
    setWorkspace((current) => renameWorkspaceSheet(current, sheet.id, name));
  };

  const zoomBy = (factor: number) => {
    userAdjustedViewRef.current = true;
    const bounds = stageRef.current?.getBoundingClientRect();
    const centreX = (bounds?.width ?? 0) / 2;
    const centreY = (bounds?.height ?? 0) / 2;
    setStage((current) => zoomAt(current, current.scale * factor, centreX, centreY));
  };

  return (
    <div className="@container/canvas flex min-h-0 flex-1 flex-col bg-background">
      <div
        role="tablist"
        aria-label={gt("Design views")}
        className="flex h-10 shrink-0 items-center gap-1 border-b border-border px-1.5"
      >
        <button
          type="button"
          aria-label={gt("Toggle components")}
          aria-pressed={listOpen}
          onClick={() => setListOpen((open) => !open)}
          className={cn(
            "grid size-7 shrink-0 cursor-pointer place-items-center rounded-(--control-radius) border border-transparent transition-colors",
            listOpen
              ? "bg-accent/70 text-foreground"
              : "text-muted-foreground hover:bg-accent/40 hover:text-foreground",
          )}
        >
          <PanelLeft className="size-3.5" />
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = view === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-canvas-tab={tab.id}
                onClick={() => setView(tab.id)}
                className={cn(
                  "flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-(--control-radius) border border-transparent px-2 text-xs transition-colors",
                  selected
                    ? "border-border bg-accent/70 text-foreground"
                    : "text-muted-foreground hover:bg-accent/40 hover:text-foreground",
                )}
              >
                <Icon className="size-3.5 shrink-0" />
                <span className="truncate">{messages(tab.label)}</span>
                {tab.badge ? (
                  <span
                    className={cn(
                      "rounded px-1 font-mono text-3xs tabular-nums",
                      tab.id === "checks"
                        ? "bg-warning-surface text-warning-foreground"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label={gt("Sheets")}
          className="flex max-w-[45%] shrink-0 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {sheetList.map((sheet) => {
            const active = sheet.id === activeSheetId;
            return (
              <div
                key={sheet.id}
                className={cn(
                  "flex h-7 shrink-0 items-center rounded-(--control-radius) border transition-colors",
                  active
                    ? "border-border bg-accent/70"
                    : "border-transparent text-muted-foreground hover:bg-accent/40",
                )}
              >
                <button
                  type="button"
                  aria-pressed={active}
                  aria-label={gt("Show sheet {name}", { name: sheet.name })}
                  onClick={() => showSheet(sheet.id)}
                  onDoubleClick={() => renameSheetWithPrompt(sheet)}
                  className={cn(
                    "h-7 max-w-28 cursor-pointer truncate rounded-(--control-radius) pr-1 pl-2 text-xs",
                    active ? "text-foreground" : "hover:text-foreground",
                  )}
                >
                  {sheet.name}
                </button>
                {sheetList.length > 1 ? (
                  <button
                    type="button"
                    aria-label={gt("Remove sheet {name}", { name: sheet.name })}
                    onClick={() => removeSheetFromCanvas(sheet)}
                    className="grid h-7 w-5 shrink-0 cursor-pointer place-items-center rounded-(--control-radius) text-muted-foreground hover:bg-accent/60 hover:text-foreground"
                  >
                    ×
                  </button>
                ) : null}
              </div>
            );
          })}
          <button
            type="button"
            aria-label={gt("Add sheet")}
            onClick={addSheetAndShow}
            className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-(--control-radius) border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-accent/60 hover:text-foreground"
          >
            +
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <IconButton label={gt("Fit to panel")} onClick={fitToPanel}>
            <Maximize2 className="size-3.5" />
          </IconButton>
          <IconButton label={gt("Zoom out")} onClick={() => zoomBy(1 / 1.25)}>
            <ZoomOut className="size-3.5" />
          </IconButton>
          <span className="w-9 text-center font-mono text-2xs text-muted-foreground tabular-nums">
            {Math.round(stage.scale * 100)}%
          </span>
          <IconButton label={gt("Zoom in")} onClick={() => zoomBy(1.25)}>
            <ZoomIn className="size-3.5" />
          </IconButton>
          <button
            type="button"
            onClick={runSimulation}
            disabled={running}
            className="ml-1 h-7 shrink-0 cursor-pointer rounded-(--control-radius) border border-border bg-accent/70 px-2 text-2xs font-medium text-foreground disabled:opacity-50"
          >
            {running ? gt("Running…") : gt("Run")}
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <TurnRail />
        {listOpen ? (
          <aside
            style={{ width: sidebarWidth }}
            className="relative flex shrink-0 flex-col border-r border-border bg-card/30"
          >
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={gt("Resize sidebar")}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                const startX = event.clientX;
                const startWidth = sidebarWidth;
                const move = (moveEvent: PointerEvent) => {
                  setSidebarWidth(
                    Math.min(340, Math.max(140, startWidth + moveEvent.clientX - startX)),
                  );
                };
                const up = () => {
                  window.removeEventListener("pointermove", move);
                  window.removeEventListener("pointerup", up);
                };
                window.addEventListener("pointermove", move);
                window.addEventListener("pointerup", up);
              }}
              className="absolute top-0 right-0 z-10 h-full w-1 cursor-col-resize bg-transparent hover:bg-border"
            />
            <div className="flex h-8 shrink-0 items-center gap-0.5 border-b border-border px-1">
              {(["parts", "library"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={sidebar === tab}
                  onClick={() => setSidebar(tab)}
                  className={cn(
                    "h-6 flex-1 cursor-pointer rounded px-1.5 text-2xs transition-colors",
                    sidebar === tab
                      ? "bg-accent text-foreground"
                      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                  )}
                >
                  {tab === "parts" ? gt("Parts") : gt("Library")}
                </button>
              ))}
            </div>
            {sidebar === "parts" ? (
              <ComponentList
                parts={parts}
                selectedRef={selectedRef}
                onSelect={(ref) => setSelectedRefs(ref === null ? [] : [ref])}
              />
            ) : (
              <SymbolLibrary onPlace={placeSymbol} />
            )}
          </aside>
        ) : null}
        <div ref={stageRef} className="relative flex min-w-0 flex-1">
          {spatial ? (
            <CanvasStage
              view={stage}
              onViewChange={(next) => {
                userAdjustedViewRef.current = true;
                setStage(next);
              }}
              onBackgroundClick={() => {
                setSelectedRefs([]);
                setSelectedWire(null);
              }}
            >
              <div className="flex size-full">
                {view === "schematic" ? (
                  <div className="flex size-full">
                    <CanvasSchematicView
                      parts={parts}
                      wires={wires}
                      bends={canvasBends}
                      selectedRef={selectedRef}
                      selectedRefs={selectedRefs}
                      onSelectRef={selectPart}
                      onSelectRefs={setSelectedRefs}
                      selectedWire={selectedWire}
                      onSelectWire={setSelectedWire}
                      onDeleteSelection={deleteSelection}
                      pendingPin={pendingPin}
                      onPinClick={handlePinClick}
                      onDropSymbol={placeSymbol}
                      onResizePart={(ref, sizeMm) =>
                        dispatchAction({ type: "resize", ref, sizeMm })
                      }
                      drawingParts={drawingParts}
                      drawingWires={drawingWires}
                      onMovePart={(ref, x, y) => dispatchAction({ type: "move", ref, x, y })}
                    />
                  </div>
                ) : null}
                {view === "board" ? <CanvasBoardView /> : null}
                {view === "3d" ? (
                  <Suspense fallback={null}>
                    <Canvas3dView circuitJson={circuitJson} theme={appearance} />
                  </Suspense>
                ) : null}
              </div>
            </CanvasStage>
          ) : (
            <div className="flex min-h-0 flex-1 overflow-auto">
              {view === "waves" ? <CanvasWavesView /> : null}
              {view === "checks" ? <CanvasChecksView /> : null}
              {view === "bom" ? <CanvasBomView /> : null}
            </div>
          )}
          {operatingPoint ? (
            <div className="absolute bottom-3 left-3 z-20 w-56 rounded-lg border border-border bg-card/90 p-2 backdrop-blur shadow-composer-dark">
              <div className="flex items-center gap-1 text-2xs font-medium text-foreground">
                {gt("Operating point")}
                <button
                  type="button"
                  onClick={() => setOperatingPoint(null)}
                  className="ml-auto cursor-pointer text-muted-foreground/60 hover:text-foreground"
                  aria-label={gt("Hide results")}
                >
                  ×
                </button>
              </div>
              <div className="mt-1 flex flex-col gap-0.5">
                {Object.entries(operatingPoint.nodeVoltages).map(([net, volts]) => (
                  <div key={net} className="flex justify-between text-2xs">
                    <span className="font-mono text-muted-foreground">
                      {net === "0" ? "GND" : net}
                    </span>
                    <span className="font-mono tabular-nums text-foreground">
                      {volts.toFixed(3)} V
                    </span>
                  </div>
                ))}
                {Object.entries(operatingPoint.elementCurrents).map(([ref, amps]) => (
                  <div key={ref} className="flex justify-between text-2xs">
                    <span className="font-mono text-muted-foreground">{ref}</span>
                    <span className="font-mono tabular-nums text-info">
                      {(amps * 1000).toFixed(3)} mA
                    </span>
                  </div>
                ))}
                {operatingPoint.warnings.map((warning) => (
                  <div key={warning} className="text-2xs text-warning-foreground">
                    {warning}
                  </div>
                ))}
                {Object.keys(operatingPoint.nodeVoltages).length === 0 ? (
                  <p className="text-2xs text-muted-foreground/60">
                    {gt("Nothing to simulate. Add a ground symbol and values.")}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {selectedPart ? (
            <CanvasInspector
              part={selectedPart}
              onRotate={(by) => dispatchAction({ type: "rotate", ref: selectedPart.ref, by })}
              onToggleMirror={() => dispatchAction({ type: "mirror", ref: selectedPart.ref })}
              onLabelSideChange={(side) =>
                dispatchAction({ type: "setLabelSide", ref: selectedPart.ref, side })
              }
              onValueChange={(value) =>
                dispatchAction({ type: "setValue", ref: selectedPart.ref, value })
              }
              onDelete={() => {
                dispatchAction({ type: "deletePart", ref: selectedPart.ref });
                setSelectedRefs([]);
              }}
              onClose={() => setSelectedRefs([])}
            />
          ) : null}
        </div>
      </div>

      <div className="flex h-8 shrink-0 items-center overflow-hidden border-t border-border bg-card px-1 text-2xs text-muted-foreground">
        <Stat label={gt("ERC")}>
          <span className="text-success-foreground">{design.health.erc.errors}</span>
          <span>/ {design.health.erc.warnings} warn</span>
        </Stat>
        <Stat label={gt("DRC")}>
          <span className="text-success-foreground">{gt("clean")}</span>
        </Stat>
        <Stat label={gt("Run")} className="hidden @[420px]/canvas:flex">
          <span className="font-mono tabular-nums text-foreground">#{design.health.run}</span>
          <span>{design.health.runSeconds}s</span>
        </Stat>
        <Stat label={gt("Ripple")} className="hidden @[560px]/canvas:flex">
          {/* oxlint-disable-next-line t3code/no-untranslated-copy -- sample measurement, replaced when runs land */}
          <span className="font-mono tabular-nums text-success-foreground">18.2 mV</span>
          <span className="rounded bg-success/15 px-1 font-mono">−5.9</span>
        </Stat>
        <Stat label={gt("Eff")} className="hidden @[680px]/canvas:flex">
          <span className="font-mono tabular-nums text-success-foreground">91.2%</span>
          <span className="rounded bg-success/15 px-1 font-mono">+1.8</span>
        </Stat>
        <Stat label={gt("Margins")} className="hidden @[820px]/canvas:flex">
          <span className="font-mono tabular-nums text-foreground">{design.health.margins}</span>
        </Stat>
        <div className="ml-auto hidden items-center gap-1.5 pl-2 @[560px]/canvas:flex">
          <span className="truncate">{gt("sample design")}</span>
          <span className="size-1 shrink-0 rounded-full bg-muted-foreground/40" />
          <span className="hidden font-mono @[720px]/canvas:inline">
            {gt("turn 7 · checkpointed")}
          </span>
        </div>
      </div>
    </div>
  );
}

function IconButton(props: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      onClick={props.onClick}
      className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-(--control-radius) border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-accent/60 hover:text-foreground"
    >
      {props.children}
    </button>
  );
}

function Stat(props: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        "flex h-full shrink-0 items-center gap-1.5 border-r border-border px-2 last:border-r-0",
        props.className,
      )}
    >
      <span className="text-muted-foreground/70">{props.label}</span>
      <span className="flex items-center gap-1">{props.children}</span>
    </div>
  );
}

/** One dot per checkpointed turn: the history scrubber a text diff panel cannot offer. */
function TurnRail() {
  const gt = useGT();
  return (
    <div
      aria-label={gt("Turn history")}
      className="relative flex w-7 shrink-0 flex-col items-center gap-1.5 border-r border-border py-2"
    >
      <span aria-hidden className="absolute top-4 bottom-4 w-px bg-border" />
      {CANVAS_SAMPLE_DESIGN.turns.map((turn) => (
        <span
          key={turn.id}
          className={cn(
            "relative size-2 shrink-0 rounded-full border",
            turn.state === "current" && "border-success bg-success ring-2 ring-success/25",
            turn.state === "done" && "border-success/50 bg-success/15",
            turn.state === "warning" && "border-warning/60 bg-warning-surface",
            turn.state === "empty" && "border-border bg-background",
          )}
        />
      ))}
    </div>
  );
}
