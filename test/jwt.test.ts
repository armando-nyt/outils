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
import { decodeJwt, describeAlgorithm, formatRelativeTime } from "../src/jwt/index.js";

function makeJwt(
  headerJson: string,
  payloadJson: string,
  sigBytes: Uint8Array = new Uint8Array([1, 2, 3, 4]),
): string {
  return `${encodeUtf8ToBase64Url(headerJson)}.${encodeUtf8ToBase64Url(payloadJson)}.${encodeBytesToBase64Url(sigBytes)}`;
}

describe("Base64URL & UTF-8 pure codecs", () => {
  test("encodes and decodes RFC 4648 vectors without padding", () => {
    expect(encodeUtf8ToBase64Url("")).toBe("");
    expect(encodeUtf8ToBase64Url("f")).toBe("Zg");
    expect(encodeUtf8ToBase64Url("fo")).toBe("Zm8");
    expect(encodeUtf8ToBase64Url("foo")).toBe("Zm9v");
    expect(encodeUtf8ToBase64Url("foob")).toBe("Zm9vYg");
    expect(encodeUtf8ToBase64Url("fooba")).toBe("Zm9vYmE");
    expect(encodeUtf8ToBase64Url("foobar")).toBe("Zm9vYmFy");

    expect(decodeBase64UrlToUtf8("Zg")).toEqual({ ok: true, value: "f" });
    expect(decodeBase64UrlToUtf8("Zg==")).toEqual({ ok: true, value: "f" });
    expect(decodeBase64UrlToUtf8("Zm8=")).toEqual({ ok: true, value: "fo" });
    expect(decodeBase64UrlToUtf8("Zm9vYmFy")).toEqual({ ok: true, value: "foobar" });
  });

  test("handles URL-safe - and _ characters and multi-byte UTF-8", () => {
    const bytes = new Uint8Array([0xfb, 0xff, 0xfe]);
    const encoded = encodeBytesToBase64Url(bytes);
    expect(encoded).toBe("-__-");
    expect(decodeBase64UrlToBytes(encoded)).toEqual({ ok: true, value: bytes });

    const text = "héllo 🌍 日本語";
    const encodedText = encodeUtf8ToBase64Url(text);
    expect(decodeBase64UrlToUtf8(encodedText)).toEqual({ ok: true, value: text });
  });

  test("rejects invalid Base64URL characters, lengths, and padding", () => {
    expect(decodeBase64UrlToBytes("abc+def").ok).toBe(false);
    expect(decodeBase64UrlToBytes("abc/def").ok).toBe(false);
    expect(decodeBase64UrlToBytes("a").ok).toBe(false); // length % 4 === 1
    expect(decodeBase64UrlToBytes("abcde").ok).toBe(false); // length % 4 === 1
    expect(decodeBase64UrlToBytes("Zg=").ok).toBe(false); // wrong padding total length
    expect(decodeBase64UrlToBytes("Z===").ok).toBe(false); // > 2 padding chars
    expect(decodeBase64UrlToBytes("Zg==Zg==").ok).toBe(false); // interior '='
  });

  test("rejects invalid UTF-8 byte sequences", () => {
    // Stray continuation byte
    expect(decodeUtf8(new Uint8Array([0x80])).ok).toBe(false);
    // Overlong 2-byte encoding of '/'
    expect(decodeUtf8(new Uint8Array([0xc0, 0xaf])).ok).toBe(false);
    // Overlong 3-byte encoding
    expect(decodeUtf8(new Uint8Array([0xe0, 0x80, 0xaf])).ok).toBe(false);
    // UTF-16 surrogate U+D800
    expect(decodeUtf8(new Uint8Array([0xed, 0xa0, 0x80])).ok).toBe(false);
    // Overlong 4-byte encoding
    expect(decodeUtf8(new Uint8Array([0xf0, 0x80, 0x80, 0xaf])).ok).toBe(false);
    // Code point > U+10FFFF
    expect(decodeUtf8(new Uint8Array([0xf4, 0x90, 0x80, 0x80])).ok).toBe(false);
    // Truncated 2-byte sequence
    expect(decodeUtf8(new Uint8Array([0xc2])).ok).toBe(false);
    // Truncated 4-byte sequence
    expect(decodeUtf8(new Uint8Array([0xf0, 0x9f, 0x98])).ok).toBe(false);
  });

  test("formats bytes to lowercase hex", () => {
    expect(bytesToHex(new Uint8Array([]))).toBe("");
    expect(bytesToHex(new Uint8Array([0x00, 0x0a, 0xab, 0xff]))).toBe("000aabff");
  });

  test("encodeUtf8 encodes astral characters and replaces lone surrogates", () => {
    const emojiBytes = encodeUtf8("😀");
    expect(Array.from(emojiBytes)).toEqual([0xf0, 0x9f, 0x98, 0x80]);
    expect(decodeUtf8(emojiBytes)).toEqual({ ok: true, value: "😀" });
  });
});

describe("decodeJwt", () => {
  const FIXED_NOW_MS = Date.UTC(2026, 5, 15, 12, 0, 0);
  const FIXED_NOW_SEC = Math.floor(FIXED_NOW_MS / 1000);

  test("decodes a standard 3-part JWS with claims, header metadata, and signature info", () => {
    const sig = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
    const token = makeJwt(
      JSON.stringify({ alg: "RS256", typ: "JWT", kid: "key-2026" }),
      JSON.stringify({
        iss: "https://issuer.example",
        sub: "user-123",
        aud: ["api-a", "api-b"],
        iat: FIXED_NOW_SEC - 300,
        nbf: FIXED_NOW_SEC - 60,
        exp: FIXED_NOW_SEC + 7200,
        jti: "id-99",
      }),
      sig,
    );

    const result = decodeJwt(token, FIXED_NOW_MS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.strippedBearer).toBe(false);
    expect(result.value.header.metadata).toEqual({
      alg: "RS256",
      algDescription: "RSASSA-PKCS1-v1_5 using SHA-256",
      typ: "JWT",
      kid: "key-2026",
    });
    expect(result.value.claims.timeStatus).toBe("valid");
    expect(result.value.claims.exp?.relative).toBe("in 2 hours");
    expect(result.value.claims.iat?.relative).toBe("5 minutes ago");
    expect(result.value.claims.nbf?.relative).toBe("1 minute ago");
    expect(result.value.claims.registered.map((c) => c.key)).toEqual([
      "iss",
      "sub",
      "aud",
      "exp",
      "nbf",
      "iat",
      "jti",
    ]);
    expect(result.value.claims.registered.find((c) => c.key === "aud")?.displayValue).toBe(
      "api-a, api-b",
    );
    expect(result.value.signature).toEqual({
      raw: encodeBytesToBase64Url(sig),
      byteLength: 4,
      hex: "deadbeef",
      isEmpty: false,
    });
    expect(result.value.warnings.map((w) => w.code)).toEqual(["signature-not-verified"]);
  });

  test("trims whitespace and strips case-insensitive Bearer prefix", () => {
    const token = makeJwt('{"alg":"HS256"}', '{"sub":"alice"}');
    const result = decodeJwt(`  bEaReR   ${token} \n`, FIXED_NOW_MS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.strippedBearer).toBe(true);
    expect(result.value.rawToken).toBe(token);
    expect(result.value.warnings.map((w) => w.code)).toContain("bearer-stripped");
  });

  test("preserves 64-bit integer precision in formatted JSON", () => {
    const token = makeJwt(
      '{"alg":"HS256","custom_num":9007199254740993}',
      '{"sub":"u1","account_id":9007199254740993}',
    );
    const result = decodeJwt(token, FIXED_NOW_MS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.header.formattedJson).toContain("9007199254740993");
    expect(result.value.payload.formattedJson).toContain("9007199254740993");
  });

  test("detects 5-part JWE tokens with a clear explanation", () => {
    const jwe = "eyJhbGciOiJSU0EtT0FFUCJ9.EK.IV.CT.TAG";
    const result = decodeJwt(jwe, FIXED_NOW_MS);
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.error.kind).toBe("jwe-unsupported");
    expect(result.error.message).toMatch(/JWE/i);
    expect(result.error.message).toMatch(/encrypted/i);
  });

  test("evaluates expired, not-yet-valid, and no-time-claims statuses accurately", () => {
    const expiredAtBoundary = makeJwt('{"alg":"HS256"}', JSON.stringify({ exp: FIXED_NOW_SEC }));
    const resExpired = decodeJwt(expiredAtBoundary, FIXED_NOW_MS);
    expect(resExpired.ok && resExpired.value.claims.timeStatus).toBe("expired");

    const notYetValid = makeJwt(
      '{"alg":"HS256"}',
      JSON.stringify({ nbf: FIXED_NOW_SEC + 10, exp: FIXED_NOW_SEC + 100 }),
    );
    const resNbf = decodeJwt(notYetValid, FIXED_NOW_MS);
    expect(resNbf.ok && resNbf.value.claims.timeStatus).toBe("not-yet-valid");

    const nbfAtBoundary = makeJwt(
      '{"alg":"HS256"}',
      JSON.stringify({ nbf: FIXED_NOW_SEC, exp: FIXED_NOW_SEC + 100 }),
    );
    const resNbfExact = decodeJwt(nbfAtBoundary, FIXED_NOW_MS);
    expect(resNbfExact.ok && resNbfExact.value.claims.timeStatus).toBe("valid");

    const iatOnly = makeJwt('{"alg":"HS256"}', JSON.stringify({ iat: FIXED_NOW_SEC - 10 }));
    const resNoTime = decodeJwt(iatOnly, FIXED_NOW_MS);
    expect(resNoTime.ok && resNoTime.value.claims.timeStatus).toBe("no-time-claims");
  });

  test("flags alg: none (case-insensitive) and empty signature warnings", () => {
    const token = `${encodeUtf8ToBase64Url('{"alg":"NoNe","typ":"JWT"}')}.${encodeUtf8ToBase64Url('{"sub":"anon"}')}.`;
    const result = decodeJwt(token, FIXED_NOW_MS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.signature.isEmpty).toBe(true);
    expect(result.value.signature.byteLength).toBe(0);
    expect(result.value.signature.hex).toBe("");
    const codes = result.value.warnings.map((w) => w.code);
    expect(codes).toEqual(["signature-not-verified", "alg-none", "empty-signature"]);
  });

  test("rejects malformed inputs with specific error kinds", () => {
    const empty = decodeJwt("   ", FIXED_NOW_MS);
    expect(!empty.ok && empty.error.kind).toBe("empty");

    const bareBearer = decodeJwt("Bearer   ", FIXED_NOW_MS);
    expect(!bareBearer.ok && bareBearer.error.kind).toBe("empty");
    expect(!bareBearer.ok && bareBearer.error.strippedBearer).toBe(true);

    const twoParts = decodeJwt("abc.def", FIXED_NOW_MS);
    expect(!twoParts.ok && twoParts.error.kind).toBe("invalid-structure");

    const badB64Header = decodeJwt("!!!.e30.", FIXED_NOW_MS);
    expect(!badB64Header.ok && badB64Header.error.kind).toBe("invalid-base64url");
    expect(!badB64Header.ok && badB64Header.error.segment).toBe("header");

    const badUtf8Payload = decodeJwt(
      `${encodeUtf8ToBase64Url('{"alg":"HS256"}')}.${encodeBytesToBase64Url(new Uint8Array([0xff, 0xfe]))}.`,
      FIXED_NOW_MS,
    );
    expect(!badUtf8Payload.ok && badUtf8Payload.error.kind).toBe("invalid-utf8");
    expect(!badUtf8Payload.ok && badUtf8Payload.error.segment).toBe("payload");

    const badJsonPayload = decodeJwt(
      `${encodeUtf8ToBase64Url('{"alg":"HS256"}')}.${encodeUtf8ToBase64Url("{broken")}.`,
      FIXED_NOW_MS,
    );
    expect(!badJsonPayload.ok && badJsonPayload.error.kind).toBe("invalid-json");
    expect(!badJsonPayload.ok && badJsonPayload.error.segment).toBe("payload");

    const arrayHeader = decodeJwt(
      `${encodeUtf8ToBase64Url("[1,2,3]")}.${encodeUtf8ToBase64Url('{"sub":"a"}')}.`,
      FIXED_NOW_MS,
    );
    expect(!arrayHeader.ok && arrayHeader.error.kind).toBe("invalid-object");
    expect(!arrayHeader.ok && arrayHeader.error.segment).toBe("header");

    const badSig = decodeJwt(
      `${encodeUtf8ToBase64Url('{"alg":"HS256"}')}.${encodeUtf8ToBase64Url('{"sub":"a"}')}.bad+sig`,
      FIXED_NOW_MS,
    );
    expect(!badSig.ok && badSig.error.kind).toBe("invalid-base64url");
    expect(!badSig.ok && badSig.error.segment).toBe("signature");
  });

  test("handles non-numeric or out-of-range time claims without throwing", () => {
    const token = makeJwt('{"alg":"HS256"}', '{"exp":"tomorrow","iat":1e20}');
    const result = decodeJwt(token, FIXED_NOW_MS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.claims.exp).toBeNull();
    expect(result.value.claims.iat).toBeNull();
    expect(result.value.claims.timeStatus).toBe("no-time-claims");
  });

  test("formats relative times across all granularities and describes unknown algorithms", () => {
    expect(formatRelativeTime(1000, 1000)).toBe("just now");
    expect(formatRelativeTime(1500, 1000)).toBe("just now");
    expect(formatRelativeTime(46_000, 1000)).toBe("in 45 seconds");
    expect(formatRelativeTime(0, 61_000)).toBe("1 minute ago");
    expect(formatRelativeTime(86_400_000 * 3, 0)).toBe("in 3 days");
    expect(formatRelativeTime(0, 86_400_000 * 65)).toBe("2 months ago");
    expect(formatRelativeTime(86_400_000 * 400, 0)).toBe("in 1 year");

    expect(describeAlgorithm("none")).toMatch(/Unsecured/i);
    expect(describeAlgorithm("EdDSA")).toMatch(/Edwards/i);
    expect(describeAlgorithm("CUSTOM-ALG")).toContain("CUSTOM-ALG");
  });
});
