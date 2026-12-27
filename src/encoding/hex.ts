import { describeCharacter, describePosition, isWhitespace } from "./position.js";
import type { Result } from "./types.js";

const PAIRS = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));

export function bytesToHex(bytes: Uint8Array): string {
  const pairs: string[] = [];
  for (const byte of bytes) pairs.push(PAIRS[byte] ?? "");
  return pairs.join("");
}

/** The value of a hex digit's character code, or -1. */
export function hexValue(code: number): number {
  if (code >= 0x30 && code <= 0x39) return code - 0x30;
  const lower = code | 0x20;
  return lower >= 0x61 && lower <= 0x66 ? lower - 0x61 + 10 : -1;
}

/** Ignores whitespace, and accepts upper and lower case. */
export function decodeHex(input: string): Result<Uint8Array> {
  const out = new Uint8Array(Math.floor(input.length / 2));
  let digits = 0;
  let high = 0;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (isWhitespace(code)) continue;
    const value = hexValue(code);
    if (value < 0) {
      const where = `${describePosition(input, i)}, ${describeCharacter(input, i)},`;
      return { ok: false, error: `${where} is not a hex digit.` };
    }
    if (digits % 2 === 0) high = value;
    else out[(digits - 1) / 2] = (high << 4) | value;
    digits += 1;
  }
  if (digits % 2 === 1) {
    return {
      ok: false,
      error: `Each byte needs two hex digits, but there are ${digits.toLocaleString("en")}. One is missing or extra.`,
    };
  }
  return { ok: true, value: out.slice(0, digits / 2) };
}
