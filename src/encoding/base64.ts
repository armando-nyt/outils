import { describeCharacter, describePosition, isWhitespace } from "./position.js";
import type { Result } from "./types.js";
import { decodeUtf8, encodeUtf8 } from "./utf8.js";

type Alphabet = { name: string; digits: string; values: Int16Array };

const LETTERS_AND_NUMBERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function createAlphabet(name: string, lastTwo: string): Alphabet {
  const digits = LETTERS_AND_NUMBERS + lastTwo;
  const values = new Int16Array(128).fill(-1);
  for (let i = 0; i < digits.length; i++) values[digits.charCodeAt(i)] = i;
  return { name, digits, values };
}

export const BASE64 = createAlphabet("Base64", "+/");
export const BASE64URL = createAlphabet("Base64URL", "-_");

/** Without padding. */
export function encodeBase64(bytes: Uint8Array, { digits }: Alphabet): string {
  const length = bytes.length;
  if (length === 0) return "";

  const parts: string[] = [];
  let i = 0;

  while (i + 2 < length) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    parts.push(
      digits[(triple >>> 18) & 0x3f] ?? "",
      digits[(triple >>> 12) & 0x3f] ?? "",
      digits[(triple >>> 6) & 0x3f] ?? "",
      digits[triple & 0x3f] ?? "",
    );
    i += 3;
  }

  const remaining = length - i;
  if (remaining === 1) {
    const b0 = bytes[i] ?? 0;
    parts.push(digits[(b0 >>> 2) & 0x3f] ?? "", digits[(b0 & 0x03) << 4] ?? "");
  } else if (remaining === 2) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const pair = (b0 << 8) | b1;
    parts.push(
      digits[(pair >>> 10) & 0x3f] ?? "",
      digits[(pair >>> 4) & 0x3f] ?? "",
      digits[(pair & 0x0f) << 2] ?? "",
    );
  }

  return parts.join("");
}

/** Reads the first `length` characters, or gives null if one is not a digit. */
function decodeDigits(input: string, length: number, { values }: Alphabet): Uint8Array | null {
  const out = new Uint8Array(Math.floor((length * 3) / 4));
  let outIndex = 0;
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < length; i++) {
    const value = values[input.charCodeAt(i)] ?? -1;
    if (value < 0) return null;
    buffer = ((buffer << 6) | value) & 0xffff;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[outIndex] = (buffer >>> bits) & 0xff;
      outIndex += 1;
    }
  }
  return out;
}

/**
 * For text a person pasted: ignores whitespace, accepts missing padding, and
 * says where anything else is wrong.
 */
export function decodeLooseBase64(input: string, alphabet: Alphabet): Result<Uint8Array> {
  const { name, values } = alphabet;
  const fail = (error: string) => ({ ok: false, error }) as const;
  let length = 0;
  let padding = 0;
  let paddingIndex = -1;
  let lastIndex = -1;

  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    if (isWhitespace(code)) continue;
    if (code === 0x3d /* '=' */) {
      if (padding === 0) paddingIndex = i;
      padding += 1;
    } else if ((values[code] ?? -1) < 0) {
      return fail(
        `${describePosition(input, i)}, ${describeCharacter(input, i)}, is not valid ${name}.`,
      );
    } else if (padding > 0) {
      return fail(
        `${describePosition(input, paddingIndex)} is “=”, which can only be at the end of ${name}.`,
      );
    } else {
      length += 1;
      lastIndex = i;
    }
  }

  const remainder = length % 4;
  if (remainder === 1) {
    return fail(
      `${name} cannot have ${length.toLocaleString("en")} ${length === 1 ? "character" : "characters"}, without spaces and “=”. One is missing or extra.`,
    );
  }
  const expected = remainder === 0 ? 0 : 4 - remainder;
  if (padding > 0 && padding !== expected) {
    return fail(`Expected ${expected || "no"} “=” at the end, but found ${padding}.`);
  }
  // The last digit holds bits that belong to no byte. Every encoder leaves them 0.
  const spareBits = remainder === 2 ? 0x0f : remainder === 3 ? 0x03 : 0;
  if (((values[input.charCodeAt(lastIndex)] ?? 0) & spareBits) !== 0) {
    return fail(
      `${describePosition(input, lastIndex)}, ${describeCharacter(input, lastIndex)}, cannot be the last one. The text may be cut short.`,
    );
  }

  const digits = input.replace(/[\s=]+/g, "");
  return { ok: true, value: decodeDigits(digits, length, alphabet) ?? new Uint8Array(0) };
}

export function encodeBytesToBase64Url(bytes: Uint8Array): string {
  return encodeBase64(bytes, BASE64URL);
}

/** For tokens, where whitespace or partial padding is a mistake. */
export function decodeBase64UrlToBytes(input: string): Result<Uint8Array> {
  let end = input.length;
  while (end > 0 && input.charCodeAt(end - 1) === 0x3d /* '=' */) end -= 1;
  const padding = input.length - end;

  if (padding > 0 && (padding > 2 || input.length % 4 !== 0)) {
    return { ok: false, error: "Invalid Base64URL padding." };
  }
  if (end % 4 === 1) return { ok: false, error: "Invalid Base64URL length." };

  const value = decodeDigits(input, end, BASE64URL);
  return value ? { ok: true, value } : { ok: false, error: "Invalid Base64URL character." };
}

export function encodeUtf8ToBase64Url(input: string): string {
  return encodeBytesToBase64Url(encodeUtf8(input));
}

export function decodeBase64UrlToUtf8(input: string): Result<string> {
  const bytes = decodeBase64UrlToBytes(input);
  return bytes.ok ? decodeUtf8(bytes.value) : bytes;
}
