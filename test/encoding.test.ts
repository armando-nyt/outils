import { describe, expect, test } from "vitest";
import {
  decode,
  encodeBytes,
  encodeText,
  type Format,
  suggestFormat,
} from "../src/encoding/index.js";

const encodeOk = (text: string, format: Format) => {
  const result = encodeText(text, format);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
const decodeOk = (encoded: string, format: Format) => {
  const result = decode(encoded, format);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
const decodeError = (encoded: string, format: Format) => {
  const result = decode(encoded, format);
  return result.ok ? null : result.error;
};

describe("published examples (RFC 4648 section 10)", () => {
  test.each([
    ["", "", ""],
    ["f", "Zg==", "66"],
    ["fo", "Zm8=", "666F"],
    ["foo", "Zm9v", "666F6F"],
    ["foob", "Zm9vYg==", "666F6F62"],
    ["fooba", "Zm9vYmE=", "666F6F6261"],
    ["foobar", "Zm9vYmFy", "666F6F626172"],
  ])("%j", (text, base64, hex) => {
    expect(encodeOk(text, "base64")).toBe(base64);
    expect(decodeOk(base64, "base64").text).toBe(text);
    expect(encodeOk(text, "base64url")).toBe(base64.replaceAll("=", ""));
    expect(decodeOk(base64, "base64url").text).toBe(text);
    expect(encodeOk(text, "hex")).toBe(hex.toLowerCase());
    expect(decodeOk(hex, "hex").text).toBe(text);
  });
});

test("the last two digits differ between Base64 and Base64URL", () => {
  const bytes = new Uint8Array([0xfb, 0xef, 0xbe, 0xff, 0xff, 0xff, 0xfb]);
  expect(encodeBytes(bytes, "base64")).toBe("++++////+w==");
  expect(encodeBytes(bytes, "base64url")).toBe("----____-w");
  expect(decodeOk("++++////+w==", "base64").bytes).toEqual(bytes);
  expect(decodeOk("----____-w", "base64url").bytes).toEqual(bytes);
});

test.each<[string, string, string, string]>([
  ["é", "w6k=", "%C3%A9", "c3a9"],
  ["👋", "8J+Riw==", "%F0%9F%91%8B", "f09f918b"],
  ["\0", "AA==", "%00", "00"],
  ["a b+c", "YSBiK2M=", "a%20b%2Bc", "6120622b63"],
  ["a\r\nb", "YQ0KYg==", "a%0D%0Ab", "610d0a62"],
])("text that is not plain ASCII letters: %j", (text, base64, url, hex) => {
  for (const [format, encoded] of [
    ["base64", base64],
    ["url", url],
    ["hex", hex],
  ] as const) {
    expect(encodeOk(text, format)).toBe(encoded);
    expect(decodeOk(encoded, format).text).toBe(text);
  }
});

test("every ASCII character is URL encoded as encodeURIComponent does it", () => {
  const ascii = String.fromCharCode(...Array(128).keys());
  expect(encodeOk(ascii, "url")).toBe(encodeURIComponent(ascii));
});

test("the last Base64 digit is refused when it holds bits that belong to no byte", () => {
  const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const accepted = (start: string) =>
    [...digits].filter((digit) => decode(start + digit, "base64").ok).join("");
  expect(accepted("Z")).toBe("AQgw");
  expect(accepted("Zm")).toBe("AEIMQUYcgkosw048");
  expect(accepted("Zm9")).toBe(digits);
});

test("whitespace is ignored in Base64 and hex, and padding can be missing", () => {
  expect(decodeOk(" Zm9v\r\n\tYg ", "base64").text).toBe("foob");
  expect(decodeOk("Zm\u00a09v", "base64").text).toBe("foo");
  expect(decodeOk("Zg = =\n", "base64").text).toBe("f");
  expect(decodeOk("66 6F\n6f", "hex").text).toBe("foo");
  expect(decodeOk(" \n", "base64").text).toBe("");
});

test("URL decoding keeps everything that is not an escape, spaces and + included", () => {
  expect(decodeOk("a+b c%2bé👋", "url").text).toBe("a+b c+é👋");
});

test.each<[Format, string, string]>([
  ["base64", "Zm9vYmFyZm9vY-Jh", "Character 14, “-”, is not valid Base64."],
  ["base64", "Zm9v\nZm\u200b9v", "Line 2, character 3, U+200B, is not valid Base64."],
  ["base64", "Zm9v👋", "Character 5, “👋”, is not valid Base64."],
  ["base64url", "ab+/", "Character 3, “+”, is not valid Base64URL."],
  [
    "base64",
    "Zm9vY",
    "Base64 cannot have 5 characters, without spaces and “=”. One is missing or extra.",
  ],
  ["base64", "Zg==Zg==", "Character 3 is “=”, which can only be at the end of Base64."],
  ["base64", "Zg=", "Expected 2 “=” at the end, but found 1."],
  ["base64", "Zm9v=", "Expected no “=” at the end, but found 1."],
  ["base64", "Zh==", "Character 2, “h”, cannot be the last one. The text may be cut short."],
  ["base64", "Zm9", "Character 3, “9”, cannot be the last one. The text may be cut short."],
  ["hex", "66 6g", "Character 5, “g”, is not a hex digit."],
  ["hex", "0x66", "Character 2, “x”, is not a hex digit."],
  ["hex", "666", "Each byte needs two hex digits, but there are 3. One is missing or extra."],
  ["url", "100%", "Character 4 is “%”, which needs two hex digits after it."],
  ["url", "👋é%zz", "Character 3 is “%”, which needs two hex digits after it."],
  ["url", "%41%4", "Character 4 is “%”, which needs two hex digits after it."],
])("%s: %j is refused with a reason", (format, encoded, error) => {
  expect(decodeError(encoded, format)).toBe(error);
});

test("half of a surrogate pair is an error, not a crash or a replacement character", () => {
  const error = "Character 3 is half of a character (U+D83D), which cannot be encoded.";
  for (const format of ["base64", "base64url", "url", "hex"] as const) {
    expect(encodeText("👋a\ud83db", format)).toEqual({ ok: false, error });
  }
  expect(decodeError("👋a\ud83db", "url")).toBe(error);
  expect(encodeText("\udc4b", "hex").ok).toBe(false);
});

test.each<[Format, string, number[]]>([
  ["base64", "//4=", [0xff, 0xfe]],
  ["hex", "c3", [0xc3]],
  ["hex", "eda080", [0xed, 0xa0, 0x80]],
  ["url", "a%FF", [0x61, 0xff]],
])("%s: %s holds bytes that are not text", (format, encoded, bytes) => {
  const result = decodeOk(encoded, format);
  expect(result.text).toBeNull();
  expect([...result.bytes]).toEqual(bytes);
});

test.each<[string, Format, Format | null]>([
  ["cafe", "base64", "hex"],
  ["48656c6c6f", "base64", "hex"],
  ["48 65 6c 6c 6f", "base64url", "hex"],
  ["a%20b", "base64", "url"],
  ["a%20b", "hex", "url"],
  ["%zz", "base64", null],
  ["_-_-", "base64", "base64url"],
  ["+/+/", "base64url", "base64"],
  ["SGVsbG8=", "hex", "base64"],
  ["SGVsbG8=", "url", "base64"],
  ["48656c6c6f", "url", "hex"],
  // Already right, or nothing to go on.
  ["Zm9v", "base64", null],
  ["Zm9v", "base64url", null],
  ["AQIDBAUG", "base64", null],
  ["a%20b", "url", null],
  ["hello-world", "url", null],
  ["hello world", "base64", null],
  ["ab", "base64", null],
  ["550e8400-e29b-41d4-a716-446655440000", "base64", null],
  ["", "base64", null],
])("%j read as %s suggests %s", (encoded, current, suggested) => {
  expect(suggestFormat(encoded, current)).toBe(suggested);
});
