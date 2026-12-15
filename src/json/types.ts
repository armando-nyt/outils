export type JsonPrimitive = string | number | boolean | null;
export type JsonObject = { [key: string]: JsonValue };
export type JsonArray = JsonValue[];
export type JsonValue = JsonPrimitive | JsonObject | JsonArray;

export type JsonNodeKind = "object" | "array" | "string" | "number" | "boolean" | "null";

export type JsonTreeNode = {
  path: string;
  key: string | number | null;
  kind: JsonNodeKind;
  depth: number;
  value: JsonValue;
  children: JsonTreeNode[];
  childCount: number;
};

export type JsonStats = {
  totalNodes: number;
  maxDepth: number;
  objectCount: number;
  arrayCount: number;
  primitiveCount: number;
  byteLength: number;
};

export type JsonParseError = {
  message: string;
  line?: number;
  column?: number;
};

export type JsonParseResult =
  | { ok: true; value: JsonValue; tree: JsonTreeNode; stats: JsonStats }
  | { ok: false; error: JsonParseError };
