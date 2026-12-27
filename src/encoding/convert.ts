import { BASE64, BASE64URL, decodeLooseBase64, encodeBase64 } from "./base64.js";
import { bytesToHex, decodeHex } from "./hex.js";
import { describePosition } from "./position.js";
import type { Format, Result } from "./types.js";
import { decodeUrl, encodeUrl } from "./url.js";
import { decodeUtf8, encodeUtf8 } from "./utf8.js";

export function encodeBytes(bytes: Uint8Array, format: Format): string {
  switch (format) {
    case "base64": {
      const digits = encodeBase64(bytes, BASE64);
      return digits.padEnd(Math.ceil(digits.length / 4) * 4, "=");
    }
    case "base64url":
      return encodeBase64(bytes, BASE64URL);
    case "url":
      return encodeUrl(bytes);
    case "hex":
      return bytesToHex(bytes);
  }
}

/** Half of a surrogate pair has no UTF-8 form, so it cannot be encoded. */
function findUnpairedSurrogate(text: string): string | null {
  const index = text.search(/\p{Surrogate}/u);
  if (index < 0) return null;
  const code = text.charCodeAt(index).toString(16).toUpperCase();
  return `${describePosition(text, index)} is half of a character (U+${code}), which cannot be encoded.`;
}

export function encodeText(text: string, format: Format): Result<string> {
  const error = findUnpairedSurrogate(text);
  if (error) return { ok: false, error };
  return { ok: true, value: encodeBytes(encodeUtf8(text), format) };
}

function decodeBytes(encoded: string, format: Format): Result<Uint8Array> {
  switch (format) {
    case "base64":
      return decodeLooseBase64(encoded, BASE64);
    case "base64url":
      return decodeLooseBase64(encoded, BASE64URL);
    case "url": {
      const error = findUnpairedSurrogate(encoded);
      return error ? { ok: false, error } : decodeUrl(encoded);
    }
    case "hex":
      return decodeHex(encoded);
  }
}

/** `text` is null when the bytes are not valid UTF-8. */
export type Decoded = { bytes: Uint8Array; text: string | null };

export function decode(encoded: string, format: Format): Result<Decoded> {
  const bytes = decodeBytes(encoded, format);
  if (!bytes.ok) return bytes;
  const text = decodeUtf8(bytes.value);
  return { ok: true, value: { bytes: bytes.value, text: text.ok ? text.value : null } };
}
