import { matchSequences } from "./match.js";
import type { DiffOptions, DiffPart } from "./types.js";

const TOKEN = /[\p{L}\p{M}\p{N}_]+|\s+|./gsu;
const WORD_EFFORT = 200;
/** Past this many words, two lines are marked as changed throughout. */
const MAX_WORDS = 50_000;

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

/** Marks the words that differ between two lines. */
export function compareWords(
  before: string,
  after: string,
  options: DiffOptions,
): { before: DiffPart[]; after: DiffPart[] } {
  const beforeTokens = tokenize(before);
  const afterTokens = tokenize(after);
  if (beforeTokens.length + afterTokens.length > MAX_WORDS) {
    return { before: [{ text: before, changed: true }], after: [{ text: after, changed: true }] };
  }
  const keyOf = (token: string) => (options.ignoreCase ? token.toLowerCase() : token);
  const matches = matchSequences(beforeTokens.map(keyOf), afterTokens.map(keyOf), WORD_EFFORT);
  return {
    before: toParts(beforeTokens, new Set(matches.map(([index]) => index)), options),
    after: toParts(afterTokens, new Set(matches.map(([, index]) => index)), options),
  };
}

function toParts(
  tokens: readonly string[],
  matched: ReadonlySet<number>,
  { ignoreWhitespace = false }: DiffOptions,
): DiffPart[] {
  const isChanged = (index: number) =>
    index >= 0 &&
    index < tokens.length &&
    !matched.has(index) &&
    !(ignoreWhitespace && isBlank(tokens[index] as string));

  const parts: { text: string; changed: boolean }[] = [];
  tokens.forEach((text, index) => {
    // The space between two changed words reads better as part of the change.
    const changed =
      isChanged(index) || (isBlank(text) && isChanged(index - 1) && isChanged(index + 1));
    const last = parts.at(-1);
    if (last?.changed === changed) last.text += text;
    else parts.push({ text, changed });
  });
  return parts;
}
