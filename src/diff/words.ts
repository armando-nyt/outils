import { matchSequences } from "./match.js";
import type { DiffOptions, DiffPart } from "./types.js";

const TOKEN = /[\p{L}\p{M}\p{N}_]+|\s+|./gsu;
const WORD = /^[\p{L}\p{M}\p{N}_]/u;
const WORD_EFFORT = 200;
/** How many words ahead to look for the changed form of a word. */
const WORD_LOOKAHEAD = 20;
/** Anything shorter, such as a letter or a bracket, is found inside other text by chance. */
const MIN_KEPT = 3;
/** Anything longer is not searched for inside other text: with repeated letters that is very slow. */
const MAX_SEARCHED = 100;

export function tokenize(line: string): string[] {
  return line.match(TOKEN) ?? [];
}

export function isBlank(text: string): boolean {
  return text.trim() === "";
}

/** How alike two lines are, from 0 to 1, by the text of the tokens they share. */
export function similarity(before: readonly string[], after: readonly string[]): number {
  const counts = new Map<string, number>();
  let total = 0;
  for (const token of before) {
    if (isBlank(token)) continue;
    counts.set(token, (counts.get(token) ?? 0) + 1);
    total += token.length;
  }
  let shared = 0;
  for (const token of after) {
    if (isBlank(token)) continue;
    total += token.length;
    const count = counts.get(token) ?? 0;
    if (count === 0) continue;
    counts.set(token, count - 1);
    shared += 2 * token.length;
  }
  return total === 0 ? 1 : shared / total;
}

/** The part of two lines between the start and the end that they share. */
export type Middle = { start: number; beforeEnd: number; afterEnd: number };

export function findMiddle(before: string, after: string): Middle {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before[start] === after[start]) start++;
  while (start > 0 && !(isTokenEdge(before, start) && isTokenEdge(after, start))) start--;
  let end = 0;
  while (end < shorter - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  while (
    end > 0 &&
    !(isTokenEdge(before, before.length - end) && isTokenEdge(after, after.length - end))
  ) {
    end--;
  }
  return { start, beforeEnd: before.length - end, afterEnd: after.length - end };
}

/** Whether tokenize() is sure to split the text here, by looking only at the characters beside it. */
function isTokenEdge(text: string, at: number): boolean {
  if (at === 0 || at === text.length) return true;
  const previous = text[at - 1] as string;
  const next = text.slice(at, at + 2);
  if (!/[ -~\t]/.test(previous) || !isBoundary(text, at)) return false;
  return !(WORD.test(previous) && WORD.test(next)) && !(isBlank(previous) && /^\s/.test(next));
}

/** Marks what differs between two lines: whole words, or part of a word that mostly stayed. */
export function compareWords(
  before: string,
  after: string,
  options: DiffOptions,
  { start, beforeEnd, afterEnd }: Middle = findMiddle(before, after),
): { before: DiffPart[]; after: DiffPart[] } {
  const beforeTokens = tokenize(before.slice(start, beforeEnd));
  const afterTokens = tokenize(after.slice(start, afterEnd));
  const keyOf = (token: string) => (options.ignoreCase ? token.toLowerCase() : token);
  const matches = matchSequences(beforeTokens.map(keyOf), afterTokens.map(keyOf), WORD_EFFORT);

  const beforePieces = beforeTokens.map((text): DiffPart[] => [{ text, changed: true }]);
  const afterPieces = afterTokens.map((text): DiffPart[] => [{ text, changed: true }]);
  let nextBefore = 0;
  let nextAfter = 0;
  for (const [i, j] of [...matches, [beforeTokens.length, afterTokens.length] as const]) {
    refineWords(beforePieces, afterPieces, [nextBefore, i], [nextAfter, j], options);
    if (i < beforeTokens.length) {
      beforePieces[i] = [{ text: beforeTokens[i] as string, changed: false }];
      afterPieces[j] = [{ text: afterTokens[j] as string, changed: false }];
    }
    nextBefore = i + 1;
    nextAfter = j + 1;
  }
  const withEnds = (pieces: DiffPart[][], line: string, end: number) => [
    [{ text: line.slice(0, start), changed: false }],
    ...pieces,
    [{ text: line.slice(end), changed: false }],
  ];
  return {
    before: joinPieces(withEnds(beforePieces, before, beforeEnd), options),
    after: joinPieces(withEnds(afterPieces, after, afterEnd), options),
  };
}

type Range = readonly [start: number, end: number];

/** Within a stretch of changed words, finds words that only changed in part, such as foo and foobar. */
function refineWords(
  before: DiffPart[][],
  after: DiffPart[][],
  [beforeStart, beforeEnd]: Range,
  [afterStart, afterEnd]: Range,
  options: DiffOptions,
): void {
  let from = afterStart;
  for (let i = beforeStart; i < beforeEnd; i++) {
    const word = before[i]?.[0]?.text ?? "";
    if (!WORD.test(word)) continue;
    for (let j = from; j < Math.min(afterEnd, from + WORD_LOOKAHEAD); j++) {
      const other = after[j]?.[0]?.text ?? "";
      const split = WORD.test(other) ? splitWords(word, other, options) : null;
      if (!split) continue;
      before[i] = split.before;
      after[j] = split.after;
      from = j + 1;
      break;
    }
  }
}

/** Splits two words around what they share, or gives null when that is less than half of the shorter. */
function splitWords(
  before: string,
  after: string,
  options: DiffOptions,
): { before: DiffPart[]; after: DiffPart[] } | null {
  const shared = findShared(before, after, options);
  const length = shared.reduce((total, piece) => total + piece.length, 0);
  if (length === 0 || length * 2 < Math.min(before.length, after.length)) return null;
  // A letter or two turn up in any long word.
  if (length < MIN_KEPT && length * 2 < Math.max(before.length, after.length)) return null;
  const toPieces = (word: string, side: "before" | "after") => {
    const pieces: DiffPart[] = [];
    let at = 0;
    for (const piece of shared) {
      const start = piece[side];
      if (start > at) pieces.push({ text: word.slice(at, start), changed: true });
      at = start + piece.length;
      pieces.push({ text: word.slice(start, at), changed: false });
    }
    if (at < word.length) pieces.push({ text: word.slice(at), changed: true });
    return pieces;
  };
  return { before: toPieces(before, "before"), after: toPieces(after, "after") };
}

type Shared = { before: number; after: number; length: number };

/** What two texts share: all of the shorter if the longer holds it, or else their start and end. */
function findShared(before: string, after: string, { ignoreCase }: DiffOptions): Shared[] {
  const a = ignoreCase ? before.toLowerCase() : before;
  const b = ignoreCase ? after.toLowerCase() : after;
  // Lowercasing can lengthen a few letters, and positions would no longer line up.
  if (a.length !== before.length || b.length !== after.length) return [];

  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  const inside = shorter.length <= MAX_SEARCHED ? longer.indexOf(shorter) : -1;
  if (inside !== -1 && isBoundary(longer, inside) && isBoundary(longer, inside + shorter.length)) {
    const [beforeAt, afterAt] = shorter === a ? [0, inside] : [inside, 0];
    return [{ before: beforeAt, after: afterAt, length: shorter.length }];
  }

  let start = 0;
  while (start < shorter.length && a[start] === b[start]) start++;
  while (start > 0 && !(isBoundary(a, start) && isBoundary(b, start))) start--;
  const room = shorter.length - start;
  let end = 0;
  while (end < room && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  while (end > 0 && !(isBoundary(a, a.length - end) && isBoundary(b, b.length - end))) end--;
  return [
    { before: 0, after: 0, length: start },
    { before: a.length - end, after: b.length - end, length: end },
  ].filter((piece) => piece.length > 0);
}

/** Whether text can be cut here without splitting a character from its second half or its accent. */
function isBoundary(text: string, at: number): boolean {
  return at === 0 || at === text.length || !/^[\p{M}\udc00-\udfff]/u.test(text.slice(at, at + 2));
}

/** How much of two lines is the same start and end, from 0 to 1, for lines with no whole word in common. */
export function edgeSimilarity(before: string, after: string, options: DiffOptions): number {
  const a = before.trim();
  const b = after.trim();
  const shorter = Math.min(a.length, b.length);
  if (shorter === 0) return 0;
  const shared = findShared(a, b, options).reduce((total, piece) => total + piece.length, 0);
  // A line that was only added to is the same line, however much was added.
  if (shared === shorter && shorter >= MIN_KEPT)
    return Math.max(0.5, (2 * shared) / (a.length + b.length));
  return (2 * shared) / (a.length + b.length);
}

function joinPieces(
  tokens: readonly (readonly DiffPart[])[],
  { ignoreWhitespace = false }: DiffOptions,
): DiffPart[] {
  const parts: { text: string; changed: boolean }[] = [];
  tokens.forEach((pieces, index) => {
    // The space between two changes reads better as part of the change.
    const isJoined =
      isSpace(pieces) &&
      isChangedWord(tokens[index - 1]?.at(-1)) &&
      isChangedWord(tokens[index + 1]?.[0]);
    for (const piece of pieces) {
      if (piece.text === "") continue;
      const isIgnored = ignoreWhitespace && isBlank(piece.text);
      const changed = isJoined || (piece.changed && !isIgnored);
      const last = parts.at(-1);
      if (last?.changed === changed) last.text += piece.text;
      else parts.push({ text: piece.text, changed });
    }
  });
  return parts;
}

function isSpace(pieces: readonly DiffPart[]): boolean {
  return pieces.every((piece) => isBlank(piece.text));
}

function isChangedWord(piece: DiffPart | undefined): boolean {
  return piece?.changed === true && !isBlank(piece.text);
}
