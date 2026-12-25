import { type Match, matchSequences } from "./match.js";
import type { DiffLine, DiffOptions, DiffPart, DiffRow, DiffSection, TextDiff } from "./types.js";
import { compareWords, edgeSimilarity, isBlank, similarity, tokenize } from "./words.js";

/** Lines less alike than this are shown as one removed and one added, with no words marked. */
const MIN_SIMILARITY = 0.4;
/** Above this many combinations, changed lines are paired in order instead of by likeness. */
const MAX_PAIRINGS = 2500;
/** The same, counted in words looked at: a few very long lines cost as much as many short ones. */
const MAX_PAIRING_WORDS = 1_000_000;

/**
 * Characters compared word by word in one diff. Finding words is the slow part, so
 * later lines are only shown as removed and added.
 */
const MAX_WORD_CHARACTERS = 500_000;

/** What is left of that. Comparing two lines spends their length, if there is enough. */
type Budget = { left: number };

function spend(budget: Budget, before: string, after: string): boolean {
  const cost = before.length + after.length;
  if (cost > budget.left) return false;
  budget.left -= cost;
  return true;
}

const MAX_LINES = 50_000;
const MAX_CHARACTERS = 2_000_000;

/** Whether a text is so large that comparing it could freeze the page. */
export function isTooLarge(text: string): boolean {
  if (text.length > MAX_CHARACTERS) return true;
  let lines = 1;
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) lines++;
  return lines > MAX_LINES;
}

/** Splits text into lines that keep their line break, so joining them gives the text back. */
function splitLines(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/** Compares two texts line by line, then word by word within the lines that changed. */
export function compareText(before: string, after: string, options: DiffOptions = {}): TextDiff {
  const beforeLines = splitLines(before);
  const afterLines = splitLines(after);
  const keyOf = (line: string) => {
    const ended = options.ignoreFinalNewline ? withoutBreak(line) : line;
    const spaced = options.ignoreWhitespace ? ended.replace(/\s+/g, "") : ended;
    return options.ignoreCase ? spaced.toLowerCase() : spaced;
  };
  const matches = matchSequences(beforeLines.map(keyOf), afterLines.map(keyOf));

  const rows: DiffRow[] = [];
  let added = 0;
  let removed = 0;
  let nextBefore = 0;
  let nextAfter = 0;
  const budget: Budget = { left: MAX_WORD_CHARACTERS };
  const end: Match = [beforeLines.length, afterLines.length];
  for (const [i, j] of [...matches, end]) {
    removed += i - nextBefore;
    added += j - nextAfter;
    const gap = {
      before: beforeLines.slice(nextBefore, i),
      after: afterLines.slice(nextAfter, j),
    };
    for (const row of changedRows(gap, nextBefore, nextAfter, options, budget)) rows.push(row);
    if (i < beforeLines.length && j < afterLines.length) {
      rows.push({
        changed: false,
        before: toLine(beforeLines[i] as string, i),
        after: toLine(afterLines[j] as string, j),
      });
    }
    nextBefore = i + 1;
    nextAfter = j + 1;
  }
  return { rows, added, removed };
}

function toLine(line: string, index: number, parts?: readonly DiffPart[]): DiffLine {
  const text = withoutBreak(line);
  return {
    number: index + 1,
    text,
    parts: parts ?? (text === "" ? [] : [{ text, changed: false }]),
    missingNewline: !line.endsWith("\n"),
  };
}

function withoutBreak(line: string): string {
  return line.endsWith("\n") ? line.slice(0, -1) : line;
}

/** Lays out lines that changed together, putting each beside the one it most resembles. */
function changedRows(
  gap: { before: readonly string[]; after: readonly string[] },
  beforeStart: number,
  afterStart: number,
  options: DiffOptions,
  budget: Budget,
): DiffRow[] {
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  const pairs = pairLines(gap.before, gap.after, options, budget);
  for (const [pairI, pairJ] of [...pairs, [gap.before.length, gap.after.length] as const]) {
    while (i < pairI || j < pairJ) {
      const before = i < pairI ? toLine(gap.before[i] as string, beforeStart + i++) : null;
      const after = j < pairJ ? toLine(gap.after[j] as string, afterStart + j++) : null;
      if (before) rows.push({ changed: true, before, after });
      else if (after) rows.push({ changed: true, before, after });
    }
    if (i === gap.before.length || j === gap.after.length) continue;
    const before = gap.before[i] as string;
    const after = gap.after[j] as string;
    const words = spend(budget, before, after)
      ? compareWords(withoutBreak(before), withoutBreak(after), options)
      : null;
    rows.push({
      changed: true,
      before: toLine(before, beforeStart + i++, words?.before),
      after: toLine(after, afterStart + j++, words?.after),
    });
  }
  return rows;
}

function countWords(lines: readonly string[][]): number {
  return lines.reduce((total, tokens) => total + tokens.length, 0);
}

/** Pairs lines without crossing over, so that the pairs are as alike as possible overall. */
function pairLines(
  before: readonly string[],
  after: readonly string[],
  options: DiffOptions,
  budget: Budget,
): Match[] {
  if (before.length === 1 && after.length === 1) {
    // One line in place of another: worth comparing if anything at all stayed.
    if (!spend(budget, before[0] as string, after[0] as string)) return [];
    const words = compareWords(before[0] as string, after[0] as string, options);
    return words.before.some((part) => !part.changed && !isBlank(part.text)) ? [[0, 0]] : [];
  }

  const tokensOf = (line: string) => tokenize(options.ignoreCase ? line.toLowerCase() : line);
  const beforeTokens = before.map(tokensOf);
  const afterTokens = after.map(tokensOf);
  const likeness = (i: number, j: number) => {
    const score = Math.max(
      similarity(beforeTokens[i] as string[], afterTokens[j] as string[]),
      edgeSimilarity(before[i] as string, after[j] as string, options),
    );
    return score >= MIN_SIMILARITY ? score : 0;
  };

  const pairings = before.length * after.length;
  const wordsLookedAt =
    after.length * countWords(beforeTokens) + before.length * countWords(afterTokens);
  if (pairings > MAX_PAIRINGS || wordsLookedAt > MAX_PAIRING_WORDS) {
    const shorter = Math.min(before.length, after.length);
    return Array.from({ length: shorter }, (_, i): Match => [i, i]).filter(
      ([i, j]) => likeness(i, j) > 0,
    );
  }

  const scores = before.map((_, i) => after.map((_, j) => likeness(i, j)));
  // best[i][j]: the best total for before[i..] and after[j..].
  const best = Array.from({ length: before.length + 1 }, () =>
    new Array<number>(after.length + 1).fill(0),
  );
  const bestAt = (i: number, j: number) => best[i]?.[j] ?? 0;
  const scoreAt = (i: number, j: number) => scores[i]?.[j] ?? 0;
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      const paired = scoreAt(i, j) + bestAt(i + 1, j + 1);
      (best[i] as number[])[j] = Math.max(paired, bestAt(i + 1, j), bestAt(i, j + 1));
    }
  }

  const pairs: Match[] = [];
  let i = 0;
  let j = 0;
  while (i < before.length && j < after.length) {
    const score = scoreAt(i, j);
    if (score > 0 && bestAt(i, j) === score + bestAt(i + 1, j + 1)) pairs.push([i++, j++]);
    else if (bestAt(i, j) === bestAt(i + 1, j)) i++;
    else j++;
  }
  return pairs;
}

/** Splits rows into stretches to show, with `context` unchanged rows around each change, and to fold. */
export function foldRows(rows: readonly DiffRow[], context: number): DiffSection[] {
  const isShown = new Uint8Array(rows.length);
  rows.forEach((row, index) => {
    if (!row.changed) return;
    isShown.fill(1, Math.max(0, index - context), index + context + 1);
  });

  const sections: DiffSection[] = [];
  for (let start = 0; start < rows.length; ) {
    let end = start + 1;
    while (end < rows.length && isShown[end] === isShown[start]) end++;
    sections.push({ folded: !isShown[start], rows: rows.slice(start, end) });
    start = end;
  }
  return sections;
}
