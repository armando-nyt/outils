export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export type JsonNodeKind = "object" | "array" | "string" | "number" | "boolean" | "null";

export type JsonTreeNode = {
  path: string;
  key: string | number | null;
  kind: JsonNodeKind;
  depth: number;
  value: JsonValue;
  rawText: string;
  children: JsonTreeNode[];
};

export type JsonStats = {
  totalNodes: number;
  maxDepth: number;
  byteLength: number;
};

export type JsonParseError = {
  message: string;
  line?: number;
  column?: number;
};

export type JsonParseResult =
  | { ok: true; value: JsonValue; rawText: string; tree: JsonTreeNode; stats: JsonStats }
  | { ok: false; error: JsonParseError };
