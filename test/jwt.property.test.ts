import fc from "fast-check";
import { describe, expect, test } from "vitest";
import {
  bytesToHex,
  decodeBase64UrlToBytes,
  decodeBase64UrlToUtf8,
  decodeUtf8,
  encodeBytesToBase64Url,
  encodeUtf8,
  encodeUtf8ToBase64Url,
} from "../src/encoding/index.js";
import { decodeJwt } from "../src/jwt/index.js";

const safeUnicodeStringArb = fc.string({ unit: "grapheme" });

const simpleJsonObjectArb = fc.dictionary(
  fc.string({ minLength: 1, maxLength: 16 }),
  fc.oneof(
    fc.string({ maxLength: 32 }),
    fc.integer({ min: -1_000_000, max: 1_000_000 }),
    fc.boolean(),
    fc.constant(null),
  ),
  { maxKeys: 8 },
);

describe("JWT & Base64URL property-based invariants", () => {
  test("Base64URL byte encode -> decode is a lossless round-trip with URL-safe output", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 256 }), (bytes) => {
        const encoded = encodeBytesToBase64Url(bytes);
        expect(encoded).toMatch(/^[A-Za-z0-9_-]*$/);
        expect(encoded.length % 4).not.toBe(1);

        const decoded = decodeBase64UrlToBytes(encoded);
        expect(decoded.ok).toBe(true);
        if (decoded.ok) {
          expect(Array.from(decoded.value)).toEqual(Array.from(bytes));
        }
      }),
    );
  });

  test("UTF-8 encode -> decode is a lossless round-trip for well-formed Unicode strings", () => {
    fc.assert(
      fc.property(safeUnicodeStringArb, (text) => {
        const bytes = encodeUtf8(text);
        const decoded = decodeUtf8(bytes);
        expect(decoded).toEqual({ ok: true, value: text });
      }),
    );
  });

  test("UTF-8 Base64URL encode -> decode round-trips any well-formed Unicode string", () => {
    fc.assert(
      fc.property(safeUnicodeStringArb, (text) => {
        const encoded = encodeUtf8ToBase64Url(text);
        expect(decodeBase64UrlToUtf8(encoded)).toEqual({ ok: true, value: text });
      }),
    );
  });

  test("bytesToHex produces lowercase hex of exact length 2 * byteLength", () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 128 }), (bytes) => {
        const hex = bytesToHex(bytes);
        expect(hex).toHaveLength(bytes.length * 2);
        expect(hex).toMatch(/^[0-9a-f]*$/);
      }),
    );
  });

  test("decodeJwt round-trips valid 3-part tokens with optional Bearer prefix and whitespace", () => {
    fc.assert(
      fc.property(
        simpleJsonObjectArb,
        simpleJsonObjectArb,
        fc.uint8Array({ maxLength: 64 }),
        fc.boolean(),
        (headerObj, payloadObj, sigBytes, withBearer) => {
          const headerPart = encodeUtf8ToBase64Url(JSON.stringify(headerObj));
          const payloadPart = encodeUtf8ToBase64Url(JSON.stringify(payloadObj));
          const sigPart = encodeBytesToBase64Url(sigBytes);
          const rawToken = `${headerPart}.${payloadPart}.${sigPart}`;
          const input = withBearer ? `  Bearer ${rawToken}  ` : `  ${rawToken}  `;

          const result = decodeJwt(input, 1_700_000_000_000);
          expect(result.ok).toBe(true);
          if (!result.ok) return;

          expect(result.value.strippedBearer).toBe(withBearer);
          expect(result.value.rawToken).toBe(rawToken);
          expect(result.value.header.value).toEqual(headerObj);
          expect(result.value.payload.value).toEqual(payloadObj);
          expect(result.value.signature.byteLength).toBe(sigBytes.length);
          expect(result.value.signature.hex).toBe(bytesToHex(sigBytes));
          expect(result.value.signature.isEmpty).toBe(sigBytes.length === 0);
          expect(result.value.warnings.some((w) => w.code === "signature-not-verified")).toBe(true);
        },
      ),
    );
  });

  test("time status invariants hold for arbitrary nbf, exp, and now timestamps", () => {
    const epochSecArb = fc.integer({ min: 0, max: 4_000_000_000 });

    fc.assert(
      fc.property(epochSecArb, epochSecArb, epochSecArb, (nbfSec, expSec, nowSec) => {
        const token = `${encodeUtf8ToBase64Url('{"alg":"HS256"}')}.${encodeUtf8ToBase64Url(
          JSON.stringify({ nbf: nbfSec, exp: expSec }),
        )}.AQID`;

        const result = decodeJwt(token, nowSec * 1000);
        expect(result.ok).toBe(true);
        if (!result.ok) return;

        if (nowSec >= expSec) {
          expect(result.value.claims.timeStatus).toBe("expired");
        } else if (nowSec < nbfSec) {
          expect(result.value.claims.timeStatus).toBe("not-yet-valid");
        } else {
          expect(result.value.claims.timeStatus).toBe("valid");
        }
      }),
    );
  });

  test("decodeJwt never throws on arbitrary fuzz inputs", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (fuzz) => {
        const result = decodeJwt(fuzz, 1_700_000_000_000);
        expect(typeof result.ok).toBe("boolean");
      }),
    );
  });
});
