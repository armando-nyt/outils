import type { Result } from "./types.js";

/** Writes U+FFFD for an unpaired surrogate. Look for one first where that matters. */
export function encodeUtf8(input: string): Uint8Array {
  const bytes: number[] = [];

  for (let i = 0; i < input.length; i++) {
    const codeUnit = input.charCodeAt(i);
    let codePoint = codeUnit;

    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = i + 1 < input.length ? input.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        codePoint = 0x10000 + ((codeUnit - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
      } else {
        codePoint = 0xfffd;
      }
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      codePoint = 0xfffd;
    }

    if (codePoint <= 0x7f) {
      bytes.push(codePoint);
    } else if (codePoint <= 0x7ff) {
      bytes.push(0xc0 | (codePoint >>> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint <= 0xffff) {
      bytes.push(
        0xe0 | (codePoint >>> 12),
        0x80 | ((codePoint >>> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >>> 18),
        0x80 | ((codePoint >>> 12) & 0x3f),
        0x80 | ((codePoint >>> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }

  return Uint8Array.from(bytes);
}

export function decodeUtf8(bytes: Uint8Array): Result<string> {
  const chunks: string[] = [];
  const length = bytes.length;
  let i = 0;

  while (i < length) {
    const b0 = bytes[i] ?? 0;

    if (b0 <= 0x7f) {
      chunks.push(String.fromCharCode(b0));
      i += 1;
      continue;
    }

    if (b0 >= 0xc2 && b0 <= 0xdf) {
      if (i + 1 >= length) {
        return { ok: false, error: "Invalid UTF-8: unexpected end of 2-byte sequence." };
      }
      const b1 = bytes[i + 1] ?? 0;
      if ((b1 & 0xc0) !== 0x80) {
        return { ok: false, error: "Invalid UTF-8: malformed continuation byte." };
      }
      const codePoint = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
      chunks.push(String.fromCharCode(codePoint));
      i += 2;
      continue;
    }

    if (b0 >= 0xe0 && b0 <= 0xef) {
      if (i + 2 >= length) {
        return { ok: false, error: "Invalid UTF-8: unexpected end of 3-byte sequence." };
      }
      const b1 = bytes[i + 1] ?? 0;
      const b2 = bytes[i + 2] ?? 0;
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) {
        return { ok: false, error: "Invalid UTF-8: malformed continuation byte." };
      }
      if (b0 === 0xe0 && b1 < 0xa0) {
        return { ok: false, error: "Invalid UTF-8: overlong 3-byte sequence." };
      }
      if (b0 === 0xed && b1 >= 0xa0) {
        return { ok: false, error: "Invalid UTF-8: surrogate code point is not allowed." };
      }
      const codePoint = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      chunks.push(String.fromCharCode(codePoint));
      i += 3;
      continue;
    }

    if (b0 >= 0xf0 && b0 <= 0xf4) {
      if (i + 3 >= length) {
        return { ok: false, error: "Invalid UTF-8: unexpected end of 4-byte sequence." };
      }
      const b1 = bytes[i + 1] ?? 0;
      const b2 = bytes[i + 2] ?? 0;
      const b3 = bytes[i + 3] ?? 0;
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) {
        return { ok: false, error: "Invalid UTF-8: malformed continuation byte." };
      }
      if (b0 === 0xf0 && b1 < 0x90) {
        return { ok: false, error: "Invalid UTF-8: overlong 4-byte sequence." };
      }
      if (b0 === 0xf4 && b1 > 0x8f) {
        return { ok: false, error: "Invalid UTF-8: code point exceeds U+10FFFF." };
      }
      const codePoint =
        ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      const offset = codePoint - 0x10000;
      chunks.push(String.fromCharCode(0xd800 + (offset >>> 10), 0xdc00 + (offset & 0x3ff)));
      i += 4;
      continue;
    }

    return {
      ok: false,
      error: `Invalid UTF-8 leading byte 0x${b0.toString(16).padStart(2, "0")}.`,
    };
  }

  return { ok: true, value: chunks.join("") };
}
