import { describe, expect, it } from "vite-plus/test";

import {
  KicadParseError,
  atomAt,
  child,
  childNumber,
  children,
  listHead,
  numberAt,
  parseSExpr,
} from "../src/sexpr.ts";
import { parseRoot } from "./helpers.ts";

describe("parseSExpr", () => {
  it("keeps parentheses and quotes inside quoted strings as text", () => {
    const root = parseRoot(String.raw`(a "value (with) parens" "say \"hi\" \\ done" b)`);

    expect(root.items[1]).toEqual({
      kind: "atom",
      value: "value (with) parens",
      quoted: true,
    });
    expect(root.items[2]).toEqual({
      kind: "atom",
      value: 'say "hi" \\ done',
      quoted: true,
    });
    expect(atomAt(root, 3)).toBe("b");
  });

  it("reads nested lists and bare atoms", () => {
    const root = parseRoot("(root (outer (inner 1 2.5)) tail)");

    expect(listHead(root)).toBe("root");
    expect(children(root, "outer")).toHaveLength(1);
    expect(listHead(child(root, "outer"))).toBe("outer");
    expect(childNumber(root, "missing")).toBeUndefined();
    expect(numberAt(parseRoot("(n 1.5)"), 1)).toBe(1.5);
    expect(numberAt(parseRoot("(n abc)"), 1)).toBeUndefined();
  });

  it("keeps unknown element names instead of rejecting them", () => {
    const root = parseRoot('(unknown_element (flagged yes) "text")');

    expect(listHead(root)).toBe("unknown_element");
    expect(children(root, "flagged")).toHaveLength(1);
  });

  it("reads every top-level list", () => {
    expect(parseSExpr("(a 1) (b 2)").map((node) => listHead(node))).toEqual(["a", "b"]);
  });

  it("reports the position of an unterminated string", () => {
    try {
      parseSExpr('(a "unterminated)');
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(KicadParseError);
      expect((error as KicadParseError).line).toBe(1);
      expect((error as Error).message).toContain("unterminated string at 1:");
    }
  });

  it("reports an unterminated list", () => {
    expect(() => parseSExpr("(a (b 1)")).toThrow(/unterminated list/);
  });
});
