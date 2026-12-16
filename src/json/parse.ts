import type {
  JsonNodeKind,
  JsonParseError,
  JsonParseResult,
  JsonStats,
  JsonTreeNode,
  JsonValue,
} from "./types.js";

const IDENTIFIER_KEY_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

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

function getKind(value: JsonValue): JsonNodeKind {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  switch (typeof value) {
    case "object":
      return "object";
    case "string":
      return "string";
    case "number":
      return "number";
    case "boolean":
      return "boolean";
  }
}

export function buildJsonTree(value: JsonValue): {
  tree: JsonTreeNode;
  stats: Omit<JsonStats, "byteLength">;
} {
  let totalNodes = 0;
  let maxDepth = 0;

  function visit(
    current: JsonValue,
    path: string,
    key: string | number | null,
    depth: number,
  ): JsonTreeNode {
    totalNodes += 1;
    if (depth > maxDepth) {
      maxDepth = depth;
    }

    const kind = getKind(current);

    if (kind === "array") {
      const items = current as JsonValue[];
      return {
        path,
        key,
        kind,
        depth,
        value: current,
        children: items.map((item, index) =>
          visit(item, formatJsonPath(path, index), index, depth + 1),
        ),
      };
    }

    if (kind === "object") {
      const entries = Object.entries(current as Record<string, JsonValue>);
      return {
        path,
        key,
        kind,
        depth,
        value: current,
        children: entries.map(([childKey, childValue]) =>
          visit(childValue, formatJsonPath(path, childKey), childKey, depth + 1),
        ),
      };
    }

    return {
      path,
      key,
      kind,
      depth,
      value: current,
      children: [],
    };
  }

  return {
    tree: visit(value, "$", null, 0),
    stats: { totalNodes, maxDepth },
  };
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
  if (node.kind === "string") return JSON.stringify(node.value);
  if (node.kind === "null") return "null";
  return String(node.value);
}

export function serializeNodeForCopy(node: JsonTreeNode): string {
  if (node.kind === "string") return String(node.value);
  return formatJson(node.value, 2);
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
    const { tree, stats } = buildJsonTree(value);
    return {
      ok: true,
      value,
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
