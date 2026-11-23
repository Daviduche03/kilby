// @effect-diagnostics nodeBuiltinImport:off -- tests read the hand-authored fixtures from disk.
import * as NodeFS from "node:fs";

import { parseSExpr } from "../src/sexpr.ts";
import type { SExprList } from "../src/sexpr.ts";

export function readFixture(name: string): string {
  return NodeFS.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
}

export function parseRoot(source: string): SExprList {
  const root = parseSExpr(source)[0];
  if (!root) throw new Error("expected one top-level list");
  return root;
}
