import { type Decoded, decode } from "./convert.js";
import type { Format, Result } from "./types.js";

const ESCAPE = /%[0-9a-f]{2}/i;
const HEX = /^\s*[0-9a-f][0-9a-f\s]*$/i;

/** Its length and "-" make every UUID valid Base64URL. */
const UUID = /^\s*[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\s*$/i;

/** Text with something in it, and no control characters but tabs and line breaks. */
function isReadable(result: Result<Decoded>): boolean {
  return (
    result.ok && Boolean(result.value.text) && !/[^\P{Cc}\t\n\r]/u.test(result.value.text ?? "")
  );
}

/**
 * Another format that `encoded` looks like, or null. It is only a guess:
 * "cafe" is a word, hex and Base64.
 */
export function suggestFormat(encoded: string, current: Format): Format | null {
  if (UUID.test(encoded)) return null;
  const now = decode(encoded, current);
  // Any plain word is valid URL encoding, so there only an escape shows that it is right.
  if (current === "url" ? now.ok && ESCAPE.test(encoded) : isReadable(now)) return null;

  if (current !== "url" && ESCAPE.test(encoded) && decode(encoded, "url").ok) return "url";
  if (current !== "hex" && HEX.test(encoded)) {
    const hex = decode(encoded, "hex");
    if (hex.ok && hex.value.bytes.length >= 2) return "hex";
  }
  for (const format of ["base64", "base64url"] as const) {
    if (format === current) continue;
    const isSibling = current === "base64" || current === "base64url";
    // The two differ in two characters. Without those, they give the same result.
    if (isSibling && now.ok) continue;
    const result = decode(encoded, format);
    if (isSibling ? result.ok : isReadable(result)) return format;
  }
  return null;
}
