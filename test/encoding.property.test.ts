import fc from "fast-check";
import { expect, test } from "vitest";
import { decode, encodeBytes, encodeText, type Format } from "../src/encoding/index.js";

const formats: Format[] = ["base64", "base64url", "url", "hex"];
const anyText = fc.string({ unit: "binary", maxLength: 200 });

test.each(formats)("%s: decoding encoded text gives it back", (format) => {
  fc.assert(
    fc.property(anyText, (text) => {
      const encoded = encodeText(text, format);
      expect(encoded.ok && decode(encoded.value, format)).toMatchObject({ value: { text } });
    }),
  );
});

test.each(formats)("%s: decoding encoded bytes gives them back", (format) => {
  fc.assert(
    fc.property(fc.uint8Array({ maxLength: 200 }), (bytes) => {
      const result = decode(encodeBytes(bytes, format), format);
      expect(result.ok && [...result.value.bytes]).toEqual([...bytes]);
    }),
  );
});

test("encoding agrees with the platform's own functions", () => {
  fc.assert(
    fc.property(anyText, fc.uint8Array({ maxLength: 200 }), (text, bytes) => {
      expect(encodeText(text, "url")).toEqual({ ok: true, value: encodeURIComponent(text) });
      expect(encodeBytes(bytes, "base64")).toBe(btoa(String.fromCharCode(...bytes)));
    }),
  );
});

test("Base64 that is accepted is read as atob reads it, and encodes back to itself", () => {
  const nearBase64 = fc.string({ unit: fc.constantFrom(..."AZaz09+/= \n-"), maxLength: 12 });
  fc.assert(
    fc.property(nearBase64, (encoded) => {
      const result = decode(encoded, "base64");
      if (!result.ok) return;
      expect(String.fromCharCode(...result.value.bytes)).toBe(atob(encoded));
      const digits = encoded.replace(/[\s=]/g, "");
      expect(encodeBytes(result.value.bytes, "base64url")).toBe(
        digits.replaceAll("+", "-").replaceAll("/", "_"),
      );
    }),
    { numRuns: 1000 },
  );
});

test.each(formats)("%s: any text decodes or gives an error, and never throws", (format) => {
  fc.assert(
    fc.property(
      fc.string({ unit: fc.constantFrom(..."aF9%+/=-_ \n\ud83d\udc4bé"), maxLength: 30 }),
      (text) => {
        const result = decode(text, format);
        expect(result.ok || result.error.length > 0).toBe(true);
        expect(typeof encodeText(text, format).ok).toBe("boolean");
      },
    ),
  );
});
