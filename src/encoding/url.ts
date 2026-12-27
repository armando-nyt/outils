import { hexValue } from "./hex.js";
import { describePosition } from "./position.js";
import type { Result } from "./types.js";
import { encodeUtf8 } from "./utf8.js";

/** What encodeURIComponent leaves as it is. */
const UNESCAPED = /[A-Za-z0-9\-_.!~*'()]/;

const ENCODED_BYTES = Array.from({ length: 256 }, (_, byte) => {
  const character = String.fromCharCode(byte);
  if (UNESCAPED.test(character)) return character;
  return `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
});

/** Like encodeURIComponent, but for any bytes. */
export function encodeUrl(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (const byte of bytes) parts.push(ENCODED_BYTES[byte] ?? "");
  return parts.join("");
}

/** Characters that are not percent-encoded stand for themselves, "+" included. */
export function decodeUrl(input: string): Result<Uint8Array> {
  const source = encodeUtf8(input);
  const out = new Uint8Array(source.length);
  let length = 0;
  for (let i = 0; i < source.length; i++) {
    let byte = source[i] ?? 0;
    if (byte === 0x25 /* '%' */) {
      const high = hexValue(source[i + 1] ?? 0);
      const low = hexValue(source[i + 2] ?? 0);
      if (high < 0 || low < 0) {
        const where = describePosition(input, input.search(/%(?![0-9a-f]{2})/i));
        return { ok: false, error: `${where} is “%”, which needs two hex digits after it.` };
      }
      byte = (high << 4) | low;
      i += 2;
    }
    out[length] = byte;
    length += 1;
  }
  return { ok: true, value: out.slice(0, length) };
}
