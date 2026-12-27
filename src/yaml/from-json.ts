import { Document, Pair, Scalar, type ScalarTag, YAMLMap, YAMLSeq } from "yaml";
import { type JsonTreeNode, parseJson } from "../json/index.js";
import { toYamlNumber } from "./number.js";
import { type ConversionOptions, type ConversionResult, TOO_DEEP, TOO_LONG } from "./types.js";

/** Text to write into the YAML exactly as it is. */
class Verbatim {
  constructor(readonly text: string) {}
}

const VERBATIM_TAG: ScalarTag = {
  tag: "!verbatim",
  default: true,
  identify: (value) => value instanceof Verbatim,
  resolve: (text) => text,
  stringify: ({ value }) => (value as Verbatim).text,
};

/** Characters that YAML does not allow as they are, or that nobody could see. */
const HIDDEN = /\p{Cc}|[\u2028\u2029\ufeff\ufffe\uffff]/gu;
const NEEDS_ESCAPES = /(?![\t\n])\p{Cc}|[\u2028\u2029\ufeff\ufffe\uffff]|\p{Surrogate}/u;
/** Lines that start a text with space, or hold only space, can change in a "|" block. */
const FRAGILE_LINES = /^\n|^[ \t][\s\S]*\n|\n[ \t]+(?:\n|$)/;

function escapeText(text: string): string {
  return JSON.stringify(text).replace(
    HIDDEN,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

function toScalar(text: string): Scalar {
  const isSpecial =
    // A lone "=" has a meaning of its own in YAML 1.1, and some tools fail on it.
    text === "=" ||
    // PyYAML refuses a tab in text without quotes. In a "|" block it is fine.
    (text.includes("\t") && !text.includes("\n")) ||
    NEEDS_ESCAPES.test(text) ||
    FRAGILE_LINES.test(text);
  return new Scalar(isSpecial ? new Verbatim(escapeText(text)) : text);
}

/** Converts JSON to YAML that YAML 1.1 and 1.2 tools read the same way. */
export function jsonToYaml(
  json: string,
  { maxLength = Number.POSITIVE_INFINITY }: ConversionOptions = {},
): ConversionResult {
  let repeatedKey: string | null = null;

  function toNode(node: JsonTreeNode): Scalar | YAMLMap | YAMLSeq {
    if (node.kind === "array") {
      const list = new YAMLSeq();
      list.items = node.children.map(toNode);
      return list;
    }
    if (node.kind === "object") {
      const entries = new Map<string, JsonTreeNode>();
      for (const child of node.children) {
        const key = String(child.key);
        if (entries.has(key)) repeatedKey ??= key;
        entries.set(key, child);
      }
      const map = new YAMLMap();
      map.items = [...entries].map(([key, child]) => new Pair(toScalar(key), toNode(child)));
      return map;
    }
    if (node.kind === "string") return toScalar(node.value as string);
    // The digits as they were written: a JavaScript number would round long ones.
    return new Scalar(new Verbatim(toYamlNumber(node.rawText)));
  }

  try {
    const parsed = parseJson(json);
    if (!parsed.ok) {
      const isTooDeep = /call stack|recursion/i.test(parsed.error.message);
      return { ok: false, error: isTooDeep ? TOO_DEEP : parsed.error.message };
    }
    const document = new Document(null, {
      compat: "yaml-1.1",
      customTags: (tags) => [VERBATIM_TAG, ...tags],
    });
    const { tree } = parsed;
    // A "|" block that is the whole document is not indented, and some tools then
    // take its lines for comments or for the end of the document.
    const isTextOfLines = tree.kind === "string" && String(tree.value).includes("\n");
    document.contents = isTextOfLines
      ? new Scalar(new Verbatim(escapeText(String(tree.value))))
      : toNode(tree);
    const text = document.toString({ lineWidth: 0 });
    if (text.length > maxLength) return { ok: false, error: TOO_LONG };
    const notes =
      repeatedKey === null
        ? []
        : [
            `The key “${repeatedKey}” is in one object more than once. Only its last value is kept.`,
          ];
    return { ok: true, value: { text, notes } };
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, error: TOO_DEEP };
    throw error;
  }
}
