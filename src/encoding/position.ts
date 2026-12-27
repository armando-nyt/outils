export function isWhitespace(code: number): boolean {
  if (code < 0x80) return code === 0x20 || (code >= 0x09 && code <= 0x0d);
  return /\s/.test(String.fromCharCode(code));
}

/** Where a character is, as a person would count: "Character 14", or "Line 2, character 5". */
export function describePosition(input: string, index: number): string {
  const lines = input.slice(0, index).split("\n");
  const character = ([...(lines.at(-1) ?? "")].length + 1).toLocaleString("en");
  if (!input.includes("\n")) return `Character ${character}`;
  return `Line ${lines.length.toLocaleString("en")}, character ${character}`;
}

/** The character itself, or its code when it could not be seen. */
export function describeCharacter(input: string, index: number): string {
  const codePoint = input.codePointAt(index) ?? 0;
  const character = String.fromCodePoint(codePoint);
  if (/^[\p{L}\p{N}\p{P}\p{S}]$/u.test(character)) return `“${character}”`;
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
}
