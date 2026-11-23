/**
 * Reader for KiCad's S-expression dialect: parenthesised lists, bare atoms, and
 * double-quoted strings that may contain parentheses. Formatting is lost, structure is kept.
 */

// @effect-diagnostics extendsNativeError:off -- standalone package with no Effect dependency.
export class KicadParseError extends Error {
  readonly offset: number;
  readonly line: number;
  readonly column: number;

  constructor(message: string, offset: number, line: number, column: number) {
    super(`${message} at ${line}:${column}`);
    this.name = "KicadParseError";
    this.offset = offset;
    this.line = line;
    this.column = column;
  }
}

export interface SExprAtom {
  readonly kind: "atom";
  readonly value: string;
  readonly quoted: boolean;
}

export interface SExprList {
  readonly kind: "list";
  readonly items: readonly SExprNode[];
}

export type SExprNode = SExprAtom | SExprList;

const ESCAPES: Readonly<Record<string, string>> = {
  '"': '"',
  "\\": "\\",
  n: "\n",
  r: "\r",
  t: "\t",
};

function isWhitespace(character: string): boolean {
  return character === " " || character === "\t" || character === "\n" || character === "\r";
}

class Reader {
  private index = 0;
  private readonly source: string;

  constructor(source: string) {
    this.source = source;
  }

  get atEnd(): boolean {
    return this.index >= this.source.length;
  }

  skipTrivia(): void {
    while (!this.atEnd && isWhitespace(this.source[this.index] ?? "")) this.index++;
  }

  readNode(): SExprNode {
    this.skipTrivia();
    const character = this.source[this.index];
    if (character === undefined) throw this.error("unexpected end of input");
    if (character === "(") return this.readList();
    if (character === ")") throw this.error("unexpected ')'");
    if (character === '"') return this.readQuotedAtom();
    return this.readAtom();
  }

  readList(): SExprList {
    this.index++;
    const items: SExprNode[] = [];
    for (;;) {
      this.skipTrivia();
      const character = this.source[this.index];
      if (character === undefined) throw this.error("unterminated list");
      if (character === ")") {
        this.index++;
        return { kind: "list", items };
      }
      items.push(this.readNode());
    }
  }

  readQuotedAtom(): SExprAtom {
    this.index++;
    let value = "";
    for (;;) {
      const character = this.source[this.index];
      if (character === undefined) throw this.error("unterminated string");
      this.index++;
      if (character === '"') return { kind: "atom", value, quoted: true };
      if (character !== "\\") {
        value += character;
        continue;
      }
      const escaped = this.source[this.index];
      if (escaped === undefined) throw this.error("unterminated escape");
      this.index++;
      value += ESCAPES[escaped] ?? escaped;
    }
  }

  readAtom(): SExprAtom {
    const start = this.index;
    while (!this.atEnd) {
      const character = this.source[this.index] ?? "";
      if (character === "(" || character === ")" || character === '"' || isWhitespace(character)) {
        break;
      }
      this.index++;
    }
    if (this.index === start) throw this.error("empty atom");
    return { kind: "atom", value: this.source.slice(start, this.index), quoted: false };
  }

  error(message: string): KicadParseError {
    const before = this.source.slice(0, this.index);
    const lastNewline = before.lastIndexOf("\n");
    return new KicadParseError(
      message,
      this.index,
      before.split("\n").length,
      this.index - lastNewline,
    );
  }
}

/** Every top-level list in the file. Stray top-level atoms carry no meaning in KiCad files. */
export function parseSExpr(source: string): SExprList[] {
  const reader = new Reader(source);
  const roots: SExprList[] = [];
  for (;;) {
    reader.skipTrivia();
    if (reader.atEnd) return roots;
    const node = reader.readNode();
    if (node.kind === "list") roots.push(node);
  }
}

export function listHead(node: SExprNode | undefined): string | undefined {
  if (node?.kind !== "list") return undefined;
  const head = node.items[0];
  return head?.kind === "atom" ? head.value : undefined;
}

export function atomAt(node: SExprList, index: number): string | undefined {
  const item = node.items[index];
  return item?.kind === "atom" ? item.value : undefined;
}

export function numberAt(node: SExprList, index: number): number | undefined {
  const value = atomAt(node, index);
  if (value === undefined) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Lists named `name` directly inside `node`, in file order. */
export function children(node: SExprList, name: string): SExprList[] {
  return node.items.filter(
    (item): item is SExprList => item.kind === "list" && listHead(item) === name,
  );
}

export function child(node: SExprList, name: string): SExprList | undefined {
  return node.items.find(
    (item): item is SExprList => item.kind === "list" && listHead(item) === name,
  );
}

export function childAtom(node: SExprList, name: string): string | undefined {
  const found = child(node, name);
  return found ? atomAt(found, 1) : undefined;
}

export function childNumber(node: SExprList, name: string): number | undefined {
  const found = child(node, name);
  return found ? numberAt(found, 1) : undefined;
}

/** Every bare or quoted atom after the head, e.g. the layer names in `(layers "F.Cu" "F.Mask")`. */
export function atomValues(node: SExprList): string[] {
  return node.items.flatMap((item, index) =>
    index > 0 && item.kind === "atom" ? [item.value] : [],
  );
}

/** True when the list itself or any of its bare atoms is `word`, e.g. `(hide yes)` or bare `hide`. */
export function hasFlag(node: SExprList, word: string): boolean {
  return node.items.some((item) => item.kind === "atom" && item.value === word);
}

export function propertyMap(node: SExprList): Record<string, string> {
  const properties: Record<string, string> = {};
  for (const property of children(node, "property")) {
    const key = atomAt(property, 1);
    if (key === undefined) continue;
    properties[key] = atomAt(property, 2) ?? "";
  }
  return properties;
}

/** Keeps diagnostics short: one line per distinct problem, not one per element. */
export function addDiagnostic(diagnostics: string[], message: string): void {
  if (!diagnostics.includes(message)) diagnostics.push(message);
}
