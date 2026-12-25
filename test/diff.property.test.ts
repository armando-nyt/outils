import fc from "fast-check";
import { describe, expect, test } from "vitest";
import { compareText, type DiffRow, foldRows, formatPatch } from "../src/diff/index.js";
import { matchSequences } from "../src/diff/match.js";

/** Few distinct lines, so that texts share many of them and repeat them. */
const text = fc
  .tuple(
    fc.array(
      fc.constantFrom(
        "",
        " ",
        "a",
        "A",
        "b",
        "a b",
        "a  b",
        "\tb",
        "x = 1",
        "x = 2",
        "é",
        "foo",
        "foobar",
        "barfoo x",
      ),
      {
        maxLength: 14,
      },
    ),
    fc.constantFrom("", "\n"),
  )
  .map(([lines, end]) => lines.join("\n") + end);
const anyText = fc.oneof(text, fc.string({ unit: "binary", maxLength: 40 }));
const items = fc.array(fc.constantFrom("a", "b", "c", "d"), { maxLength: 16 });
const options = fc.record({ ignoreWhitespace: fc.boolean(), ignoreCase: fc.boolean() });

/** The length of the longest common subsequence, found the slow and simple way. */
function longestCommon(a: readonly string[], b: readonly string[]): number {
  let previous = new Array<number>(b.length + 1).fill(0);
  for (const item of a) {
    const current = [0];
    b.forEach((other, j) => {
      current.push(
        item === other
          ? (previous[j] as number) + 1
          : Math.max(previous[j + 1] as number, current[j] as number),
      );
    });
    previous = current;
  }
  return previous[b.length] as number;
}

function join(rows: readonly DiffRow[], side: "before" | "after"): string {
  return rows
    .flatMap((row) => row[side] ?? [])
    .map((line) => line.text + (line.missingNewline ? "" : "\n"))
    .join("");
}

/** Applies a patch by the unified diff rules, checking every line it mentions. */
function applyPatch(before: string, patch: string): string {
  if (patch === "") return before;
  const source = before.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const lines = patch.split("\n").slice(2, -1);
  const output: string[] = [];
  let next = 0;
  for (let i = 0; i < lines.length; ) {
    const header = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/.exec(lines[i++] as string);
    if (!header) throw new Error(`Expected a hunk header, got ${lines[i - 1]}`);
    const [start, removed, , added] = header.slice(1).map(Number) as [
      number,
      number,
      number,
      number,
    ];
    const from = removed === 0 ? start : start - 1;
    output.push(...source.slice(next, from));
    next = from;
    let beforeLeft = removed;
    let afterLeft = added;
    while (beforeLeft > 0 || afterLeft > 0) {
      const line = lines[i++] as string;
      const hasNewline = !lines[i]?.startsWith("\\");
      if (!hasNewline) i++;
      const content = line.slice(1) + (hasNewline ? "\n" : "");
      if (line[0] !== "+") {
        expect(source[next++]).toBe(content);
        beforeLeft--;
      }
      if (line[0] !== "-") {
        output.push(content);
        afterLeft--;
      }
    }
  }
  return output.concat(source.slice(next)).join("");
}

describe("matchSequences", () => {
  test("finds a longest run of matches, in order", () => {
    fc.assert(
      fc.property(items, items, (a, b) => {
        const matches = matchSequences(a, b);
        matches.forEach(([i, j], index) => {
          expect(a[i]).toBe(b[j]);
          const [lastI, lastJ] = matches[index - 1] ?? [-1, -1];
          expect(i).toBeGreaterThan(lastI);
          expect(j).toBeGreaterThan(lastJ);
        });
        expect(matches).toHaveLength(longestCommon(a, b));
      }),
      { numRuns: 2000 },
    );
  });

  test("stays correct when it runs out of effort", () => {
    fc.assert(
      fc.property(items, items, fc.integer({ min: 1, max: 3 }), (a, b, effort) => {
        const matches = matchSequences(a, b, effort);
        matches.forEach(([i, j], index) => {
          expect(a[i]).toBe(b[j]);
          const [lastI, lastJ] = matches[index - 1] ?? [-1, -1];
          expect(i).toBeGreaterThan(lastI);
          expect(j).toBeGreaterThan(lastJ);
        });
      }),
      { numRuns: 1000 },
    );
  });
});

describe("compareText", () => {
  test("rows hold both texts exactly, whatever the options", () => {
    fc.assert(
      fc.property(anyText, anyText, options, (before, after, chosen) => {
        const { rows, added, removed } = compareText(before, after, chosen);
        expect(join(rows, "before")).toBe(before);
        expect(join(rows, "after")).toBe(after);
        expect(removed).toBe(rows.filter((row) => row.changed && row.before).length);
        expect(added).toBe(rows.filter((row) => row.changed && row.after).length);
        for (const row of rows) {
          for (const line of [row.before, row.after]) {
            if (line) expect(line.parts.map((part) => part.text).join("")).toBe(line.text);
          }
        }
      }),
      { numRuns: 1000 },
    );
  });

  test("a text has no differences from itself, and changes swap with the texts", () => {
    fc.assert(
      fc.property(anyText, anyText, (a, b) => {
        expect(compareText(a, a)).toMatchObject({ added: 0, removed: 0 });
        const forward = compareText(a, b);
        const back = compareText(b, a);
        expect([back.added, back.removed]).toEqual([forward.removed, forward.added]);
      }),
    );
  });

  test("folding keeps every row in order and never hides a change", () => {
    fc.assert(
      fc.property(text, text, fc.nat(3), (before, after, context) => {
        const { rows } = compareText(before, after);
        const sections = foldRows(rows, context);
        expect(sections.flatMap((section) => section.rows)).toEqual(rows);
        for (const section of sections) {
          if (section.folded) expect(section.rows.some((row) => row.changed)).toBe(false);
        }
      }),
    );
  });
});

test("applying the patch to the first text gives the second", () => {
  fc.assert(
    fc.property(anyText, anyText, (before, after) => {
      expect(applyPatch(before, formatPatch(before, after))).toBe(after);
    }),
    { numRuns: 2000 },
  );
});
