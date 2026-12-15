import { describe, expect, test } from "vitest";
import {
  buildJsonTree,
  collectCollapsiblePaths,
  formatJson,
  formatJsonPath,
  minifyJson,
  parseJson,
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
    expect(result.tree.childCount).toBe(5);
    expect(result.stats.objectCount).toBe(1);
    expect(result.stats.arrayCount).toBe(1);
    expect(result.stats.primitiveCount).toBe(6);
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

  test("returns clear errors for empty and malformed JSON", () => {
    const empty = parseJson("   ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) {
      expect(empty.error.message).toContain("Enter or paste JSON");
    }

    const invalid = parseJson('{\n  "a": 1,\n}');
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.message.length).toBeGreaterThan(0);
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

describe("collectCollapsiblePaths and summarizeContainer", () => {
  test("collects non-empty container paths filtered by minimum depth", () => {
    const { tree } = buildJsonTree({
      a: { nested: [1, 2] },
      empty: {},
      leaf: "ok",
    });

    expect(collectCollapsiblePaths(tree, 0)).toEqual(["$", "$.a", "$.a.nested"]);
    expect(collectCollapsiblePaths(tree, 1)).toEqual(["$.a", "$.a.nested"]);
    expect(collectCollapsiblePaths(tree, 2)).toEqual(["$.a.nested"]);
    expect(collectCollapsiblePaths(tree, 3)).toEqual([]);

    expect(summarizeContainer(tree)).toBe("{ … 3 keys }");
    const firstChild = tree.children[0];
    expect(firstChild && summarizeContainer(firstChild)).toBe("{ … 1 key }");
    const nestedArr = firstChild?.children[0];
    expect(nestedArr && summarizeContainer(nestedArr)).toBe("[ … 2 items ]");
  });
});

describe("formatJson, minifyJson, and utf8ByteLength", () => {
  test("formats with configurable indent and minifies", () => {
    const value = { a: 1, b: [true, "x"] };
    expect(formatJson(value, 2)).toBe('{\n  "a": 1,\n  "b": [\n    true,\n    "x"\n  ]\n}');
    expect(formatJson(value, "\t")).toBe('{\n\t"a": 1,\n\t"b": [\n\t\ttrue,\n\t\t"x"\n\t]\n}');
    expect(minifyJson(value)).toBe('{"a":1,"b":[true,"x"]}');
  });

  test("counts UTF-8 bytes accurately for ASCII, accented, CJK, and emoji characters", () => {
    for (const sample of ["", "hello", "café", "日本語", "🚀✨"]) {
      expect(utf8ByteLength(sample)).toBe(new TextEncoder().encode(sample).byteLength);
    }
  });
});
