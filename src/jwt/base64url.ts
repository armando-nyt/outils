import type { Base64UrlResult } from "./types.js";

const BASE64URL_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const DECODE_TABLE = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64URL_ALPHABET.length; i++) {
  DECODE_TABLE[BASE64URL_ALPHABET.charCodeAt(i)] = i;
}

export function encodeBytesToBase64Url(bytes: Uint8Array): string {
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
      BASE64URL_ALPHABET[(triple >>> 18) & 0x3f] ?? "",
      BASE64URL_ALPHABET[(triple >>> 12) & 0x3f] ?? "",
      BASE64URL_ALPHABET[(triple >>> 6) & 0x3f] ?? "",
      BASE64URL_ALPHABET[triple & 0x3f] ?? "",
    );
    i += 3;
  }

  const remaining = length - i;
  if (remaining === 1) {
    const b0 = bytes[i] ?? 0;
    parts.push(
      BASE64URL_ALPHABET[(b0 >>> 2) & 0x3f] ?? "",
      BASE64URL_ALPHABET[(b0 & 0x03) << 4] ?? "",
    );
  } else if (remaining === 2) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const pair = (b0 << 8) | b1;
    parts.push(
      BASE64URL_ALPHABET[(pair >>> 10) & 0x3f] ?? "",
      BASE64URL_ALPHABET[(pair >>> 4) & 0x3f] ?? "",
      BASE64URL_ALPHABET[(pair & 0x0f) << 2] ?? "",
    );
  }

  return parts.join("");
}

export function decodeBase64UrlToBytes(input: string): Base64UrlResult<Uint8Array> {
  if (input.length === 0) {
    return { ok: true, value: new Uint8Array(0) };
  }

  let end = input.length;
  let paddingCount = 0;
  while (end > 0 && input.charCodeAt(end - 1) === 0x3d /* '=' */) {
    end -= 1;
    paddingCount += 1;
  }

  if (paddingCount > 0) {
    if (paddingCount > 2 || input.length % 4 !== 0) {
      return { ok: false, error: "Invalid Base64URL padding." };
    }
  }

  const unpaddedLength = end;
  const remainder = unpaddedLength % 4;
  if (remainder === 1) {
    return { ok: false, error: "Invalid Base64URL length." };
  }

  if (paddingCount > 0 && (unpaddedLength + paddingCount) % 4 !== 0) {
    return { ok: false, error: "Invalid Base64URL padding." };
  }

  const outLength = Math.floor((unpaddedLength * 3) / 4);
  const out = new Uint8Array(outLength);

  let inIndex = 0;
  let outIndex = 0;
  const fullGroupsEnd = unpaddedLength - remainder;

  while (inIndex < fullGroupsEnd) {
    const c0 = decodeChar(input.charCodeAt(inIndex));
    const c1 = decodeChar(input.charCodeAt(inIndex + 1));
    const c2 = decodeChar(input.charCodeAt(inIndex + 2));
    const c3 = decodeChar(input.charCodeAt(inIndex + 3));
    if (c0 < 0 || c1 < 0 || c2 < 0 || c3 < 0) {
      return { ok: false, error: "Invalid Base64URL character." };
    }

    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    out[outIndex] = (triple >>> 16) & 0xff;
    out[outIndex + 1] = (triple >>> 8) & 0xff;
    out[outIndex + 2] = triple & 0xff;

    inIndex += 4;
    outIndex += 3;
  }

  if (remainder === 2) {
    const c0 = decodeChar(input.charCodeAt(inIndex));
    const c1 = decodeChar(input.charCodeAt(inIndex + 1));
    if (c0 < 0 || c1 < 0) {
      return { ok: false, error: "Invalid Base64URL character." };
    }
    out[outIndex] = ((c0 << 2) | (c1 >>> 4)) & 0xff;
  } else if (remainder === 3) {
    const c0 = decodeChar(input.charCodeAt(inIndex));
    const c1 = decodeChar(input.charCodeAt(inIndex + 1));
    const c2 = decodeChar(input.charCodeAt(inIndex + 2));
    if (c0 < 0 || c1 < 0 || c2 < 0) {
      return { ok: false, error: "Invalid Base64URL character." };
    }
    out[outIndex] = ((c0 << 2) | (c1 >>> 4)) & 0xff;
    out[outIndex + 1] = (((c1 & 0x0f) << 4) | (c2 >>> 2)) & 0xff;
  }

  return { ok: true, value: out };
}

function decodeChar(code: number): number {
  if (code >= 128) return -1;
  return DECODE_TABLE[code] ?? -1;
}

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

export function decodeUtf8(bytes: Uint8Array): Base64UrlResult<string> {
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

export function encodeUtf8ToBase64Url(input: string): string {
  return encodeBytesToBase64Url(encodeUtf8(input));
}

export function decodeBase64UrlToUtf8(input: string): Base64UrlResult<string> {
  const decodedBytes = decodeBase64UrlToBytes(input);
  if (!decodedBytes.ok) return decodedBytes;
  return decodeUtf8(decodedBytes.value);
}

export function bytesToHex(bytes: Uint8Array): string {
  const hexParts: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    hexParts.push((bytes[i] ?? 0).toString(16).padStart(2, "0"));
  }
  return hexParts.join("");
}
