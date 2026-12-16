import { describe, expect, test } from "vitest";
import {
  buildJsonTree,
  collectAllPaths,
  collectCollapsiblePaths,
  formatJson,
  formatJsonPath,
  formatJsonText,
  formatPrimitiveValue,
  minifyJson,
  minifyJsonText,
  parseJson,
  serializeNodeForCopy,
  summarizeContainer,
  utf8ByteLength,
} from "../src/json/index.js";

describe("parseJson", () => {
  test("parses nested objects, arrays, and primitives with accurate stats", () => {
    const input = JSON.stringify(
      {
        service: "outils",
        active: true,
        retries: 3,
        meta: null,
        tags: ["net", "json"],
      },
      null,
      2,
    );

    const result = parseJson(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.tree.path).toBe("$");
    expect(result.tree.kind).toBe("object");
    expect(result.tree.children).toHaveLength(5);
    expect(result.stats.totalNodes).toBe(8);
    expect(result.stats.maxDepth).toBe(2);
    expect(result.stats.byteLength).toBe(new TextEncoder().encode(input).byteLength);
  });

  test("parses primitive root values and empty containers", () => {
    for (const raw of ["null", "true", "42", '"hello"', "{}", "[]"]) {
      const result = parseJson(raw);
      expect(result.ok, `Expected ${raw} to parse`).toBe(true);
    }

    const emptyObj = parseJson("{}");
    expect(emptyObj.ok).toBe(true);
    if (emptyObj.ok) {
      expect(summarizeContainer(emptyObj.tree)).toBe("{ }");
      expect(collectCollapsiblePaths(emptyObj.tree)).toEqual([]);
    }

    const emptyArr = parseJson("[]");
    expect(emptyArr.ok).toBe(true);
    if (emptyArr.ok) {
      expect(summarizeContainer(emptyArr.tree)).toBe("[ ]");
      expect(collectCollapsiblePaths(emptyArr.tree)).toEqual([]);
    }
  });

  test("returns clear errors without duplicating line/column info", () => {
    const empty = parseJson("   ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error.message).toContain("Enter or paste JSON");
    }

    const invalid = parseJson('{\n  "a": 1,\n}');
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.message.length).toBeGreaterThan(0);
      expect(invalid.error.line).toBe(3);
      expect(invalid.error.column).toBe(1);
      // Should never duplicate line/column suffix
      expect(invalid.error.message.match(/line\s+3/gi)).toHaveLength(1);
    }

    const truncated = parseJson('{"a": [1, 2');
    expect(truncated.ok).toBe(false);
  });
});

describe("formatJsonPath", () => {
  test("uses dot notation for valid identifiers and bracket notation otherwise", () => {
    expect(formatJsonPath("$", "user")).toBe("$.user");
    expect(formatJsonPath("$.user", "first_name")).toBe("$.user.first_name");
    expect(formatJsonPath("$.items", 0)).toBe("$.items[0]");
    expect(formatJsonPath("$", "content-type")).toBe('$["content-type"]');
    expect(formatJsonPath("$", "a.b")).toBe('$["a.b"]');
    expect(formatJsonPath("$", "")).toBe('$[""]');
  });
});

describe("tree helpers", () => {
  test("collectCollapsiblePaths, collectAllPaths, and summarizeContainer", () => {
    const { tree } = buildJsonTree({
      a: { nested: [1, 2] },
      empty: {},
      leaf: "ok",
    });

    expect(collectCollapsiblePaths(tree, 0)).toEqual(["$", "$.a", "$.a.nested"]);
    expect(collectCollapsiblePaths(tree, 1)).toEqual(["$.a", "$.a.nested"]);
    expect(collectCollapsiblePaths(tree, 2)).toEqual(["$.a.nested"]);
    expect(collectCollapsiblePaths(tree, 3)).toEqual([]);

    expect(collectAllPaths(tree).has("$.a.nested[1]")).toBe(true);
    expect(collectAllPaths(tree).has("$.missing")).toBe(false);

    expect(summarizeContainer(tree)).toBe("{ … 3 keys }");
    const firstChild = tree.children[0];
    expect(firstChild && summarizeContainer(firstChild)).toBe("{ … 1 key }");
    const nestedArr = firstChild?.children[0];
    expect(nestedArr && summarizeContainer(nestedArr)).toBe("[ … 2 items ]");
  });

  test("formatPrimitiveValue and serializeNodeForCopy", () => {
    const { tree } = buildJsonTree({ text: "hello", count: 42, flag: true, none: null });
    const [textNode, countNode, flagNode, nullNode] = tree.children;

    expect(textNode && formatPrimitiveValue(textNode)).toBe('"hello"');
    expect(textNode && serializeNodeForCopy(textNode)).toBe("hello");
    expect(countNode && formatPrimitiveValue(countNode)).toBe("42");
    expect(flagNode && formatPrimitiveValue(flagNode)).toBe("true");
    expect(nullNode && formatPrimitiveValue(nullNode)).toBe("null");
    expect(serializeNodeForCopy(tree)).toBe(formatJson(tree.value, 2));
  });
});

describe("formatJson, minifyJson, formatJsonText, minifyJsonText, and utf8ByteLength", () => {
  test("formats with configurable indent and minifies", () => {
    const value = { a: 1, b: [true, "x"] };
    expect(formatJson(value, 2)).toBe('{\n  "a": 1,\n  "b": [\n    true,\n    "x"\n  ]\n}');
    expect(formatJson(value, "\t")).toBe('{\n\t"a": 1,\n\t"b": [\n\t\ttrue,\n\t\t"x"\n\t]\n}');
    expect(minifyJson(value)).toBe('{"a":1,"b":[true,"x"]}');
  });

  test("preserves exact 64-bit integer digits and string contents in formatJsonText, minifyJsonText, and tree", () => {
    const literal = '{"id":9007199254740993}';
    const formatted = formatJsonText(literal, 2);
    expect(formatted).toBe('{\n  "id": 9007199254740993\n}');
    expect(minifyJsonText(formatted)).toBe('{"id":9007199254740993}');

    const parsed = parseJson(literal);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const idNode = parsed.tree.children[0];
    expect(idNode?.path).toBe("$.id");
    expect(idNode && formatPrimitiveValue(idNode)).toBe("9007199254740993");
    expect(idNode && serializeNodeForCopy(idNode)).toBe("9007199254740993");
    expect(serializeNodeForCopy(parsed.tree)).toBe('{\n  "id": 9007199254740993\n}');

    // Whitespace and escape sequences inside strings remain untouched
    const withEscapes = '{"msg":  "a : [1, 2] \\"quoted\\" \\\\ end" , "empty": {} }';
    expect(minifyJsonText(withEscapes)).toBe(
      '{"msg":"a : [1, 2] \\"quoted\\" \\\\ end","empty":{}}',
    );
    expect(formatJsonText(withEscapes, 2)).toBe(
      '{\n  "msg": "a : [1, 2] \\"quoted\\" \\\\ end",\n  "empty": {}\n}',
    );

    // Invalid JSON is still rejected
    expect(() => formatJsonText('{"id": }', 2)).toThrow(SyntaxError);
    expect(() => minifyJsonText('{"id": }')).toThrow(SyntaxError);
  });

  test("counts UTF-8 bytes accurately for ASCII, accented, CJK, and emoji characters", () => {
    for (const sample of ["", "hello", "café", "日本語", "🚀✨"]) {
      expect(utf8ByteLength(sample)).toBe(new TextEncoder().encode(sample).byteLength);
    }
  });
});
