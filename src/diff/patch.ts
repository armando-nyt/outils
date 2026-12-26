import { compareText, foldRows } from "./compare.js";
import type { DiffLine, DiffRow } from "./types.js";

const CONTEXT = 3;

/**
 * Writes the change from one text to another as a unified diff, for `git apply` or
 * `patch`. It always holds every difference, so applying it gives `after` exactly.
 * Texts that are the same give an empty string.
 */
export function formatPatch(before: string, after: string, fileName = "file.txt"): string {
  if (before === after) return "";
  const hunks: string[] = [];
  const position = { before: 1, after: 1 };
  for (const { folded, rows } of foldRows(compareText(before, after).rows, CONTEXT)) {
    const beforeCount = rows.filter((row) => row.before).length;
    const afterCount = rows.filter((row) => row.after).length;
    if (!folded) {
      const from = formatRange(position.before, beforeCount);
      const to = formatRange(position.after, afterCount);
      hunks.push(`@@ -${from} +${to} @@\n${unifyRows(rows).map(formatLine).join("")}`);
    }
    position.before += beforeCount;
    position.after += afterCount;
  }
  return `--- a/${fileName}\n+++ b/${fileName}\n${hunks.join("")}`;
}

/** An empty range is written as the line before it. */
function formatRange(start: number, count: number): string {
  return `${count === 0 ? start - 1 : start},${count}`;
}

export type UnifiedLine = {
  readonly kind: "same" | "removed" | "added";
  readonly line: DiffLine;
  readonly row: DiffRow;
};

/** Puts rows in one column: in each run of changes, every removed line, then every added one. */
export function unifyRows(rows: readonly DiffRow[]): UnifiedLine[] {
  const lines: UnifiedLine[] = [];
  let added: UnifiedLine[] = [];
  for (const row of rows) {
    if (!row.changed) {
      for (const line of added) lines.push(line);
      added = [];
      lines.push({ kind: "same", line: row.after, row });
      continue;
    }
    if (row.before) lines.push({ kind: "removed", line: row.before, row });
    if (row.after) added.push({ kind: "added", line: row.after, row });
  }
  return lines.concat(added);
}

const MARKS = { same: " ", removed: "-", added: "+" } as const;

function formatLine({ kind, line }: UnifiedLine): string {
  const note = line.missingNewline ? "\\ No newline at end of file\n" : "";
  return `${MARKS[kind]}${line.text}\n${note}`;
}
