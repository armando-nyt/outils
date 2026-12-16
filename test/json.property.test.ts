import fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  buildJsonTree,
  collectCollapsiblePaths,
  formatJson,
  formatJsonText,
  type JsonTreeNode,
  type JsonValue,
  minifyJson,
  minifyJsonText,
  parseJson,
  utf8ByteLength,
} from "../src/json/index.js";

const jsonValueArb = fc.jsonValue() as fc.Arbitrary<JsonValue>;

function countNodesAndMaxDepth(node: JsonTreeNode): {
  count: number;
  maxDepth: number;
  paths: string[];
} {
  let count = 1;
  let maxDepth = node.depth;
  const paths = [node.path];

  for (const child of node.children) {
    const sub = countNodesAndMaxDepth(child);
    count += sub.count;
    if (sub.maxDepth > maxDepth) maxDepth = sub.maxDepth;
    paths.push(...sub.paths);
  }

  return { count, maxDepth, paths };
}

describe("JSON module property-based invariants", () => {
  test("formatJson and minifyJson round-trip through parseJson without data loss", () => {
    fc.assert(
      fc.property(jsonValueArb, (value) => {
        const formatted = formatJson(value, 2);
        const minified = minifyJson(value);

        const parsedFormatted = parseJson(formatted);
        const parsedMinified = parseJson(minified);

        expect(parsedFormatted.ok).toBe(true);
        expect(parsedMinified.ok).toBe(true);

        if (parsedFormatted.ok && parsedMinified.ok) {
          // JSON.stringify normalizes -0 to 0; both formatted and minified must preserve JSON semantics
          const expected = JSON.parse(JSON.stringify(value)) as JsonValue;
          expect(parsedFormatted.value).toEqual(expected);
          expect(parsedMinified.value).toEqual(expected);
          expect(formatJson(parsedFormatted.value, 2)).toBe(formatted);
        }

        expect(minified.length).toBeLessThanOrEqual(formatted.length);
      }),
    );
  });

  test("buildJsonTree produces unique paths and stats matching tree traversal", () => {
    fc.assert(
      fc.property(jsonValueArb, (value) => {
        const { tree, stats } = buildJsonTree(value);
        const traversed = countNodesAndMaxDepth(tree);

        expect(stats.totalNodes).toBe(traversed.count);
        expect(stats.maxDepth).toBe(traversed.maxDepth);
        expect(new Set(traversed.paths).size).toBe(traversed.paths.length);

        const allCollapsible = collectCollapsiblePaths(tree, 0);
        const depth1Collapsible = collectCollapsiblePaths(tree, 1);
        expect(depth1Collapsible.length).toBeLessThanOrEqual(allCollapsible.length);
      }),
    );
  });

  test("formatJsonText and minifyJsonText are idempotent and preserve exact minified text", () => {
    fc.assert(
      fc.property(fc.json(), (jsonText) => {
        const formatted = formatJsonText(jsonText, 2);
        const minified = minifyJsonText(formatted);
        expect(minified).toBe(minifyJsonText(jsonText));
        expect(formatJsonText(minified, 2)).toBe(formatted);
      }),
    );
  });

  test("utf8ByteLength matches TextEncoder byteLength for arbitrary Unicode strings", () => {
    const encoder = new TextEncoder();
    fc.assert(
      fc.property(fc.string(), (text) => {
        expect(utf8ByteLength(text)).toBe(encoder.encode(text).byteLength);
      }),
    );
  });
});
