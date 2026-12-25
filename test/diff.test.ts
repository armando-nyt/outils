import { describe, expect, test } from "vitest";
import {
  compareText,
  type DiffLine,
  type DiffOptions,
  foldRows,
  formatPatch,
  isTooLarge,
} from "../src/diff/index.js";

/** Rows as text: changed words in [brackets], a line with nothing beside it as null. */
function show(before: string, after: string, options?: DiffOptions) {
  const line = (item: DiffLine | null) =>
    item?.parts.map((part) => (part.changed ? `[${part.text}]` : part.text)).join("") ?? null;
  return compareText(before, after, options).rows.map((row) => [
    row.changed ? "≠" : "=",
    line(row.before),
    line(row.after),
  ]);
}

describe("compareText", () => {
  test("marks the words that changed in a line", () => {
    expect(show("port: 80\n", "port: 443\n")).toEqual([["≠", "port: [80]", "port: [443]"]]);
    expect(show("let total = 1;\n", "let subtotal = 1;\n")).toEqual([
      ["≠", "let total = 1;", "let [sub]total = 1;"],
    ]);
  });

  test("marks only the part of a word that changed", () => {
    const changes = (before: string, after: string, options?: DiffOptions) =>
      show(before, after, options).map(([, left, right]) => [left, right]);
    expect(changes("foo", "foobar")).toEqual([["foo", "foo[bar]"]]);
    expect(changes("foobar", "foo")).toEqual([["foo[bar]", "foo"]]);
    expect(changes("bar", "foobarbaz")).toEqual([["bar", "[foo]bar[baz]"]]);
    expect(changes("getUserName()", "getUserId()")).toEqual([["getUser[Name]()", "getUser[Id]()"]]);
    expect(changes("foo one", "foobar ones")).toEqual([["foo one", "foo[bar] one[s]"]]);
    expect(changes("FOO", "foobar", { ignoreCase: true })).toEqual([["FOO", "foo[bar]"]]);
    expect(changes("foo", "foo and then a great deal more text")).toEqual([
      ["foo", "foo[ and then a great deal more text]"],
    ]);
  });

  test("marks a whole word when little of it stayed", () => {
    expect(show("on: false", "on: true")).toEqual([["≠", "on: [false]", "on: [true]"]]);
    expect(show("port 8080", "port 8443")).toEqual([["≠", "port [8080]", "port [8443]"]]);
  });

  test("never cuts a character in half", () => {
    expect(show("x caf\u0065", "x caf\u0065\u0301")).toEqual([["≠", "x caf[e]", "x caf[e\u0301]"]]);
    expect(show("ab\u{20000}", "ab\u{20001}")).toEqual([["≠", "ab[\u{20000}]", "ab[\u{20001}]"]]);
  });

  test("puts changed lines beside the ones they resemble", () => {
    expect(show("name: api\nport: 80\n", "# config\nname: web\nport: 443\n")).toEqual([
      ["≠", null, "# config"],
      ["≠", "name: [api]", "name: [web]"],
      ["≠", "port: [80]", "port: [443]"],
    ]);
  });

  test("marks no words in lines that have little in common", () => {
    expect(show("alpha beta\n", "1 + 2\n")).toEqual([["≠", "alpha beta", "1 + 2"]]);
  });

  test("numbers lines from 1 on each side", () => {
    const { rows } = compareText("a\nb\nc\n", "b\nc\nd\n");
    expect(rows.map((row) => [row.before?.number, row.after?.number])).toEqual([
      [1, undefined],
      [2, 1],
      [3, 2],
      [undefined, 3],
    ]);
  });

  test("options ignore whitespace and case, but keep each text as it was", () => {
    expect(show("if (a)\n", "IF(a)\n", { ignoreWhitespace: true, ignoreCase: true })).toEqual([
      ["=", "if (a)", "IF(a)"],
    ]);
    expect(show("a  b c\n", "a b d\n", { ignoreWhitespace: true })).toEqual([
      ["≠", "a  b [c]", "a b [d]"],
    ]);
  });

  test("a missing last line break counts, unless ignored", () => {
    expect(compareText("a", "a\nb")).toMatchObject({ added: 2, removed: 1 });
    expect(compareText("a", "a\nb", { ignoreFinalNewline: true })).toMatchObject({
      added: 1,
      removed: 0,
    });
  });

  test("treats a carriage return as part of the line", () => {
    expect(compareText("a\r\n", "a\n")).toMatchObject({ added: 1, removed: 1 });
    expect(compareText("a\r\n", "a\n", { ignoreWhitespace: true })).toMatchObject({ added: 0 });
  });

  test("handles large and awkward texts quickly", () => {
    const words = (count: number, seed: number) =>
      Array.from({ length: count }, (_, i) => `w${(i * seed) % 97}`).join(" ");
    const manyLines = (seed: number) =>
      Array.from({ length: 20_000 }, (_, i) => `line ${(i * seed) % 7919}`).join("\n");
    const start = performance.now();
    compareText(words(400_000, 7), words(400_000, 11));
    compareText(manyLines(3), manyLines(5));
    const longLines = (seed: number) =>
      Array.from({ length: 40 }, (_, i) => words(5_000, seed + i)).join("\n");
    compareText(longLines(3), longLines(50));
    expect(performance.now() - start).toBeLessThan(10_000);
  });
});

test("isTooLarge counts lines and characters", () => {
  expect(isTooLarge("\n".repeat(49_999))).toBe(false);
  expect(isTooLarge("\n".repeat(50_000))).toBe(true);
  expect(isTooLarge("a".repeat(2_000_001))).toBe(true);
});

test("foldRows keeps lines around each change and folds the rest", () => {
  const before = Array.from({ length: 12 }, (_, i) => `${i}\n`).join("");
  const sections = foldRows(compareText(before, before.replace("6\n", "x\n")).rows, 2);
  expect(sections.map(({ folded, rows }) => [folded, rows.length])).toEqual([
    [true, 4],
    [false, 5],
    [true, 3],
  ]);
});

describe("formatPatch", () => {
  test("writes a unified diff", () => {
    const before = "1\n2\n3\n4\n5\n6\n7\n8\n9\n";
    expect(formatPatch(before, before.replace("5\n", "five\n5b\n"), "n.txt")).toBe(
      "--- a/n.txt\n+++ b/n.txt\n@@ -2,7 +2,8 @@\n 2\n 3\n 4\n-5\n+five\n+5b\n 6\n 7\n 8\n",
    );
  });

  test("notes a missing last line break", () => {
    expect(formatPatch("a\n", "a", "f")).toBe(
      "--- a/f\n+++ b/f\n@@ -1,1 +1,1 @@\n-a\n+a\n\\ No newline at end of file\n",
    );
  });

  test("is empty when nothing differs", () => {
    expect(formatPatch("a\n", "a\n")).toBe("");
  });
});
