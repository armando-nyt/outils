import { describe, expect, test } from "vitest";
import {
  compareText,
  type DiffLine,
  type DiffOptions,
  foldRows,
  formatPatch,
  isTooLarge,
} from "../src/diff/index.js";
import { matchSequences } from "../src/diff/match.js";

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

  test("does not look for very short words inside longer ones", () => {
    expect(show("a cat", "banana cat")).toEqual([["≠", "[a] cat", "[banana] cat"]]);
    expect(show("i like it", "with like it")).toEqual([["≠", "[i] like it", "[with] like it"]]);
    expect(show("n = 1", "n = 10")).toEqual([["≠", "n = 1", "n = 1[0]"]]);
  });

  test("finds one change in a very long line", () => {
    const json = (id: number) =>
      JSON.stringify(Array.from({ length: 40_000 }, (_, i) => ({ id: i === 20_000 ? id : i })));
    const [row] = compareText(json(7), json(8)).rows;
    expect(row?.before?.parts.filter((part) => part.changed)).toEqual([
      { text: "7", changed: true },
    ]);
    expect(row?.after?.parts).toHaveLength(3);
  });

  test("ignores case even where lowercasing changes a word's length", () => {
    expect(show("x İstanbul", "x İstanbulu", { ignoreCase: true })).toEqual([
      ["≠", "x [İstanbul]", "x [İstanbulu]"],
    ]);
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

  test("stops looking for words after a while, so that a large diff cannot freeze the page", () => {
    const line = (word: string) => `${word} ${"same ".repeat(2_000)}${word}`;
    const text = (word: string) => Array.from({ length: 60 }, () => line(word)).join("\n");
    const { rows, added, removed } = compareText(text("one"), text("two"));
    expect([added, removed]).toEqual([60, 60]);
    const isMarked = rows.map((row) => row.after?.parts.some((part) => part.changed));
    expect(isMarked[0]).toBe(true);
    expect(isMarked.at(-1)).toBe(false);
  });
});

/** The likely ways for a text within the limits to take far too long. */
describe("large texts within the limits stay quick", () => {
  const block = (mark: string, i: number) =>
    `${Array.from({ length: 49 }, (_, j) => `  ${mark}${i}(${j}, [${mark}, ${i * j}]);`).join("\n")}\n}\n`;
  const blocks = (mark: string) => Array.from({ length: 990 }, (_, i) => block(mark, i)).join("");
  const runs = (middle: string, length: number) =>
    `${"A".repeat(length)}${middle}${"A".repeat(length)}\n`.repeat(6);

  test.each([
    ["many changed blocks", blocks("foo"), blocks("bar")],
    ["long repetitive lines", runs("B", 20_000), runs("", 40_000)],
  ])(
    "%s",
    (_, before, after) => {
      const start = performance.now();
      compareText(before, after);
      expect(performance.now() - start).toBeLessThan(2_000);
    },
    60_000,
  );

  test("lines past the pairing limit are still compared, in order", () => {
    const lines = (mark: string) =>
      Array.from({ length: 60 }, (_, i) => `key ${i} is ${mark}${i}x`).join("\n");
    const rows = show(lines("p"), lines("q"));
    expect(rows).toHaveLength(60);
    expect(rows[59]?.[2]).toContain("[");
  });
});

test("matchSequences settles for less when it runs out of effort", () => {
  let seed = 1;
  const letters = () =>
    Array.from({ length: 200 }, () => {
      seed = (seed * 48271) % 2147483647;
      return "abcdefgh"[seed % 8] ?? "";
    });
  const a = letters();
  const b = letters();
  const [quick, thorough] = [matchSequences(a, b, 5).length, matchSequences(a, b).length];
  expect(quick).toBeLessThan(thorough);
  expect(quick).toBeGreaterThan(thorough / 2);
});

test("isTooLarge counts lines and characters", () => {
  expect(isTooLarge("a\n".repeat(50_000))).toBe(false);
  expect(isTooLarge(`${"a\n".repeat(50_000)}a`)).toBe(true);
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
