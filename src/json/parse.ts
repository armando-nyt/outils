import type {
  JsonNodeKind,
  JsonParseError,
  JsonParseResult,
  JsonStats,
  JsonTreeNode,
  JsonValue,
} from "./types.js";

const IDENTIFIER_KEY_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

type TokenKind = "punct" | "string" | "number" | "boolean" | "null";

type JsonToken = {
  kind: TokenKind;
  raw: string;
  start: number;
  end: number;
};

function isWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function tokenizeValidJson(input: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  const length = input.length;
  let i = 0;

  while (i < length) {
    const code = input.charCodeAt(i);
    if (isWhitespace(code)) {
      i += 1;
      continue;
    }

    const ch = input[i];

    // Structural punctuation
    if (ch === "{" || ch === "}" || ch === "[" || ch === "]" || ch === ":" || ch === ",") {
      tokens.push({ kind: "punct", raw: ch, start: i, end: i + 1 });
      i += 1;
      continue;
    }

    // String literal
    if (ch === '"') {
      const start = i;
      i += 1;
      while (i < length) {
        const current = input[i];
        if (current === "\\") {
          i += 2;
        } else if (current === '"') {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      tokens.push({ kind: "string", raw: input.slice(start, i), start, end: i });
      continue;
    }

    // Literals: true, false, null
    if (input.startsWith("true", i)) {
      tokens.push({ kind: "boolean", raw: "true", start: i, end: i + 4 });
      i += 4;
      continue;
    }
    if (input.startsWith("false", i)) {
      tokens.push({ kind: "boolean", raw: "false", start: i, end: i + 5 });
      i += 5;
      continue;
    }
    if (input.startsWith("null", i)) {
      tokens.push({ kind: "null", raw: "null", start: i, end: i + 4 });
      i += 4;
      continue;
    }

    // Number literal
    const start = i;
    while (i < length) {
      const c = input[i];
      if (
        c === undefined ||
        isWhitespace(input.charCodeAt(i)) ||
        c === "," ||
        c === "]" ||
        c === "}" ||
        c === ":"
      ) {
        break;
      }
      i += 1;
    }
    tokens.push({ kind: "number", raw: input.slice(start, i), start, end: i });
  }

  return tokens;
}

export function formatJsonPath(parentPath: string, key: string | number): string {
  if (typeof key === "number") {
    return `${parentPath}[${key}]`;
  }
  if (IDENTIFIER_KEY_PATTERN.test(key)) {
    return `${parentPath}.${key}`;
  }
  return `${parentPath}[${JSON.stringify(key)}]`;
}

export function utf8ByteLength(input: string): number {
  let bytes = 0;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (code <= 0x7f) {
      bytes += 1;
    } else if (code <= 0x7ff) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function buildTreeFromTokens(
  input: string,
  tokens: JsonToken[],
): { tree: JsonTreeNode; stats: Omit<JsonStats, "byteLength"> } {
  let cursor = 0;
  let totalNodes = 0;
  let maxDepth = 0;

  function parseNode(path: string, key: string | number | null, depth: number): JsonTreeNode {
    totalNodes += 1;
    if (depth > maxDepth) {
      maxDepth = depth;
    }

    const token = tokens[cursor];
    if (!token) {
      throw new SyntaxError("Unexpected end of JSON input");
    }

    if (token.kind === "punct" && token.raw === "{") {
      const start = token.start;
      cursor += 1;
      const children: JsonTreeNode[] = [];
      const obj: Record<string, JsonValue> = {};

      if (tokens[cursor]?.raw === "}") {
        const end = tokens[cursor]?.end ?? start + 2;
        cursor += 1;
        return {
          path,
          key,
          kind: "object",
          depth,
          value: obj,
          rawText: input.slice(start, end),
          children,
        };
      }

      while (cursor < tokens.length) {
        const keyToken = tokens[cursor];
        if (keyToken?.kind !== "string") {
          throw new SyntaxError("Expected string key");
        }
        const entryKey = JSON.parse(keyToken.raw) as string;
        cursor += 1; // key
        cursor += 1; // ':'
        const child = parseNode(formatJsonPath(path, entryKey), entryKey, depth + 1);
        children.push(child);
        obj[entryKey] = child.value;

        const sep = tokens[cursor];
        if (sep?.raw === ",") {
          cursor += 1;
          continue;
        }
        if (sep?.raw === "}") {
          const end = sep.end;
          cursor += 1;
          return {
            path,
            key,
            kind: "object",
            depth,
            value: obj,
            rawText: input.slice(start, end),
            children,
          };
        }
        break;
      }

      throw new SyntaxError("Unterminated object");
    }

    if (token.kind === "punct" && token.raw === "[") {
      const start = token.start;
      cursor += 1;
      const children: JsonTreeNode[] = [];
      const arr: JsonValue[] = [];

      if (tokens[cursor]?.raw === "]") {
        const end = tokens[cursor]?.end ?? start + 2;
        cursor += 1;
        return {
          path,
          key,
          kind: "array",
          depth,
          value: arr,
          rawText: input.slice(start, end),
          children,
        };
      }

      let index = 0;
      while (cursor < tokens.length) {
        const child = parseNode(formatJsonPath(path, index), index, depth + 1);
        children.push(child);
        arr.push(child.value);
        index += 1;

        const sep = tokens[cursor];
        if (sep?.raw === ",") {
          cursor += 1;
          continue;
        }
        if (sep?.raw === "]") {
          const end = sep.end;
          cursor += 1;
          return {
            path,
            key,
            kind: "array",
            depth,
            value: arr,
            rawText: input.slice(start, end),
            children,
          };
        }
        break;
      }

      throw new SyntaxError("Unterminated array");
    }

    cursor += 1;
    const kind: JsonNodeKind = token.kind as JsonNodeKind;
    const value = JSON.parse(token.raw) as JsonValue;
    return {
      path,
      key,
      kind,
      depth,
      value,
      rawText: token.raw,
      children: [],
    };
  }

  return {
    tree: parseNode("$", null, 0),
    stats: { totalNodes, maxDepth },
  };
}

export function buildJsonTree(value: JsonValue): {
  tree: JsonTreeNode;
  stats: Omit<JsonStats, "byteLength">;
} {
  const serialized = JSON.stringify(value);
  return buildTreeFromTokens(serialized, tokenizeValidJson(serialized));
}

export function collectAllPaths(node: JsonTreeNode): Set<string> {
  const paths = new Set<string>();

  function walk(current: JsonTreeNode): void {
    paths.add(current.path);
    for (const child of current.children) {
      walk(child);
    }
  }

  walk(node);
  return paths;
}

export function collectCollapsiblePaths(node: JsonTreeNode, minDepth = 0): string[] {
  const paths: string[] = [];

  function walk(current: JsonTreeNode): void {
    if (current.children.length > 0) {
      if (current.depth >= minDepth) {
        paths.push(current.path);
      }
      for (const child of current.children) {
        walk(child);
      }
    }
  }

  walk(node);
  return paths;
}

export function summarizeContainer(node: JsonTreeNode): string {
  const count = node.children.length;
  if (node.kind === "object") {
    if (count === 0) return "{ }";
    return count === 1 ? "{ … 1 key }" : `{ … ${count} keys }`;
  }
  if (node.kind === "array") {
    if (count === 0) return "[ ]";
    return count === 1 ? "[ … 1 item ]" : `[ … ${count} items ]`;
  }
  return "";
}

export function formatPrimitiveValue(node: JsonTreeNode): string {
  return node.rawText;
}

export function formatJsonText(input: string, indent: number | "\t" = 2): string {
  JSON.parse(input);
  const tokens = tokenizeValidJson(input);
  const indentUnit = typeof indent === "number" ? " ".repeat(indent) : indent;
  const parts: string[] = [];
  let depth = 0;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token) continue;
    const next = tokens[i + 1];

    if (token.kind === "punct") {
      if (token.raw === "{" || token.raw === "[") {
        const closing = token.raw === "{" ? "}" : "]";
        if (next?.kind === "punct" && next.raw === closing) {
          parts.push(token.raw, closing);
          i += 1;
        } else {
          depth += 1;
          parts.push(token.raw, "\n", indentUnit.repeat(depth));
        }
      } else if (token.raw === "}" || token.raw === "]") {
        depth -= 1;
        parts.push("\n", indentUnit.repeat(depth), token.raw);
      } else if (token.raw === ",") {
        parts.push(",\n", indentUnit.repeat(depth));
      } else if (token.raw === ":") {
        parts.push(": ");
      }
    } else {
      parts.push(token.raw);
    }
  }

  return parts.join("");
}

export function minifyJsonText(input: string): string {
  JSON.parse(input);
  const tokens = tokenizeValidJson(input);
  return tokens.map((token) => token.raw).join("");
}

export function serializeNodeForCopy(node: JsonTreeNode): string {
  if (node.kind === "string") return String(node.value);
  if (node.kind === "object" || node.kind === "array") {
    return formatJsonText(node.rawText, 2);
  }
  return node.rawText;
}

function offsetToLineColumn(input: string, offset: number): { line: number; column: number } {
  const bounded = Math.max(0, Math.min(offset, input.length));
  let line = 1;
  let column = 1;
  for (let i = 0; i < bounded; i++) {
    if (input.charCodeAt(i) === 10) {
      line += 1;
      column = 1;
    } else {
      column += 1;
    }
  }
  return { line, column };
}

function parseErrorLocation(
  input: string,
  message: string,
): {
  line?: number;
  column?: number;
  hasLineInMessage: boolean;
} {
  const lineColMatch = /line\s+(\d+)\s+column\s+(\d+)/i.exec(message);
  if (lineColMatch?.[1] && lineColMatch[2]) {
    return {
      line: Number(lineColMatch[1]),
      column: Number(lineColMatch[2]),
      hasLineInMessage: true,
    };
  }

  const posMatch = /position\s+(\d+)/i.exec(message);
  if (posMatch?.[1]) {
    return {
      ...offsetToLineColumn(input, Number(posMatch[1])),
      hasLineInMessage: false,
    };
  }

  return { hasLineInMessage: false };
}

export function parseJson(input: string): JsonParseResult {
  if (input.trim().length === 0) {
    return {
      ok: false,
      error: { message: "Enter or paste JSON to inspect." },
    };
  }

  try {
    const value = JSON.parse(input) as JsonValue;
    const tokens = tokenizeValidJson(input);
    const { tree, stats } = buildTreeFromTokens(input, tokens);
    return {
      ok: true,
      value,
      rawText: input,
      tree,
      stats: {
        ...stats,
        byteLength: utf8ByteLength(input),
      },
    };
  } catch (err) {
    const rawMessage = err instanceof Error ? err.message : "Invalid JSON.";
    const location = parseErrorLocation(input, rawMessage);
    const formattedMessage =
      !location.hasLineInMessage && location.line !== undefined && location.column !== undefined
        ? `${rawMessage} (line ${location.line}, column ${location.column})`
        : rawMessage;

    const error: JsonParseError = {
      message: formattedMessage,
      ...(location.line !== undefined ? { line: location.line } : {}),
      ...(location.column !== undefined ? { column: location.column } : {}),
    };
    return { ok: false, error };
  }
}

export function formatJson(value: JsonValue, indent: number | "\t" = 2): string {
  return JSON.stringify(value, null, indent);
}

export function minifyJson(value: JsonValue): string {
  return JSON.stringify(value);
}
