import { CanvasConnection, OrchestratorMcpFailure } from "@t3tools/contracts";
import { canvasRenderPage, canvasRenderResult } from "@t3tools/shared/canvasRender";
import { searchSymbols, symbolPins } from "@t3tools/shared/canvasSymbols";
import * as Effect from "effect/Effect";

import * as CanvasService from "../../../canvas/CanvasService.ts";
import { canvasReadPart, inspectCanvas } from "../../../canvas/CanvasRead.ts";
import * as HtmlRender from "../../../htmlRender/HtmlRender.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { CanvasRenderToolkit, CanvasToolkit } from "./tools.ts";

const rejected = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

const toFailure = (error: { readonly _tag: string; readonly message: string }) =>
  rejected(error.message);

const threadIdFor = Effect.fn("CanvasToolkit.threadId")(function* (tool: string) {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  const { thread } = yield* McpInvocationContext.requireThreadScope(scope, tool);
  return thread.threadId;
});

const handlers = {
  canvas_read: McpToolAccess.readsAsCaller(() =>
    Effect.gen(function* () {
      const threadId = yield* threadIdFor("canvas_read");
      const service = yield* CanvasService.CanvasService;
      return yield* service.inspect(threadId);
    }),
  ),
  canvas_plan: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* threadIdFor("canvas_plan");
      const service = yield* CanvasService.CanvasService;
      return yield* service.plan(threadId, {
        components: input.components ?? [],
        connections: (input.connections ?? []) as ReadonlyArray<CanvasConnection>,
      });
    }),
  ),
  canvas_symbols: McpToolAccess.readsAsCaller((input) =>
    Effect.sync(() => ({
      symbols: searchSymbols(input.query, input.limit ?? 24).map(({ name, meta }) => ({
        name,
        kind: meta.kind,
        prefix: meta.prefix,
        value: meta.value,
        sizeMm: meta.sizeMm,
        pins: symbolPins(name).map((pin) => pin.name),
      })),
    })),
  ),
  canvas_add: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* threadIdFor("canvas_add");
      const service = yield* CanvasService.CanvasService;
      const result = yield* service
        .add(threadId, input.components)
        .pipe(Effect.mapError(toFailure));
      return { parts: result.parts.map(canvasReadPart) };
    }),
  ),
  canvas_wire: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* threadIdFor("canvas_wire");
      const service = yield* CanvasService.CanvasService;
      const before = yield* service.snapshot(threadId);
      const document = yield* service
        .connect(threadId, input.connections)
        .pipe(Effect.mapError(toFailure));
      return {
        added: document.wires.length - before.wires.length,
        wires: document.wires,
      };
    }),
  ),
  canvas_update: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* threadIdFor("canvas_update");
      const service = yield* CanvasService.CanvasService;
      if (
        (input.edits ?? []).length === 0 &&
        (input.remove ?? []).length === 0 &&
        (input.disconnect ?? []).length === 0 &&
        (input.bends ?? []).length === 0
      ) {
        return inspectCanvas(yield* service.snapshot(threadId));
      }
      const document = yield* service
        .update(threadId, {
          edits: input.edits ?? [],
          remove: input.remove ?? [],
          disconnect: (input.disconnect ?? []) as ReadonlyArray<CanvasConnection>,
          bends: input.bends ?? [],
        })
        .pipe(Effect.mapError(toFailure));
      return inspectCanvas(document);
    }),
  ),
  canvas_clear: McpToolAccess.actsAsCaller(() =>
    Effect.gen(function* () {
      const threadId = yield* threadIdFor("canvas_clear");
      const service = yield* CanvasService.CanvasService;
      const before = yield* service.snapshot(threadId);
      const cleared = before.parts.length > 0 || before.wires.length > 0;
      if (cleared) yield* service.clear(threadId);
      return { cleared };
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof CanvasToolkit.tools>;

const renderHandlers = {
  canvas_render: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const threadId = yield* threadIdFor("canvas_render");
      const service = yield* CanvasService.CanvasService;
      const document = yield* service.snapshot(threadId);
      const htmlRender = yield* HtmlRender.HtmlRender;
      const appearance = input.appearance ?? "dark";
      const rendered = canvasRenderResult(document, { appearance });
      const preview = yield* htmlRender
        .preview({
          html: canvasRenderPage(rendered.svg, appearance),
          width: 1600,
          appearance,
        })
        .pipe(Effect.mapError(toFailure));
      return {
        parts: document.parts.length,
        wires: document.wires.length,
        warnings: [...rendered.warnings],
        buses: rendered.report.buses.map((bus) => ({ ...bus, pins: [...bus.pins] })),
        crossings: rendered.report.crossings,
        screenshot: {
          mimeType: "image/png" as const,
          data: preview.png,
          width: preview.width,
          height: preview.capturedHeight,
        },
      };
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof CanvasRenderToolkit.tools>;

export const layer = McpToolAccess.toLayer(CanvasToolkit, handlers);

export const layerRender = McpToolAccess.toLayer(CanvasRenderToolkit, renderHandlers);
