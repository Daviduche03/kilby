import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Schema from "effect/Schema";

import {
  PROJECT_FILE_NAMES,
  type ProjectFileName,
  T3ProjectFile,
  T3_PROJECT_FILE_SCHEMA_URL,
} from "@kilby/contracts";

import { fromLenientJson } from "./schemaJson.ts";

export const T3ProjectFileFromJson = fromLenientJson(T3ProjectFile);

const decodeT3ProjectFile = Schema.decodeExit(T3ProjectFileFromJson);

export function parseT3ProjectFile(contents: string): T3ProjectFile | null {
  const decoded = decodeT3ProjectFile(contents);
  return Exit.isSuccess(decoded) ? decoded.value : null;
}

/**
 * Reads the first project file that exists, preferring kilby.json over the legacy t3.json.
 * `read` resolves undefined when that file is absent.
 */
export const readPreferredProjectFile = Effect.fn("ProjectFile.readPreferred")(function* <
  T,
  E = never,
  R = never,
>(
  read: (fileName: ProjectFileName) => Effect.Effect<T | undefined, E, R>,
): Effect.fn.Return<T | undefined, E, R> {
  for (const fileName of PROJECT_FILE_NAMES) {
    const value = yield* read(fileName);
    if (value !== undefined) return value;
  }
  return undefined;
});

export function buildT3ProjectFileJsonSchema(): Record<string, unknown> {
  const document = Schema.toJsonSchemaDocument(T3ProjectFile, { onExcessProperty: "error" });
  const jsonSchema: Record<string, unknown> = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: T3_PROJECT_FILE_SCHEMA_URL,
    ...document.schema,
  };
  if (document.definitions && Object.keys(document.definitions).length > 0) {
    jsonSchema.$defs = document.definitions;
  }
  return jsonSchema;
}
