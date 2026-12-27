import { bytesToHex, decodeBase64UrlToBytes, decodeUtf8 } from "../encoding/index.js";
import { formatJsonText, type JsonValue, parseJson } from "../json/index.js";
import { extractHeaderMetadata, inspectJwtClaims } from "./claims.js";
import type { JwtDecodeError, JwtDecodeResult, JwtSegmentName, JwtWarning } from "./types.js";

const BEARER_PREFIX_PATTERN = /^bearer(?:\s+|$)/i;

function isJsonObject(value: JsonValue): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type DecodedJsonSegment =
  | {
      ok: true;
      rawJson: string;
      formattedJson: string;
      value: Record<string, JsonValue>;
    }
  | { ok: false; error: JwtDecodeError };

function decodeJsonObjectSegment(
  segment: string,
  segmentName: Extract<JwtSegmentName, "header" | "payload">,
  strippedBearer: boolean,
): DecodedJsonSegment {
  const label = segmentName === "header" ? "Header" : "Payload";

  if (segment.length === 0) {
    return {
      ok: false,
      error: {
        kind: "invalid-json",
        segment: segmentName,
        strippedBearer,
        message: `${label} segment is empty.`,
      },
    };
  }

  const bytesResult = decodeBase64UrlToBytes(segment);
  if (!bytesResult.ok) {
    return {
      ok: false,
      error: {
        kind: "invalid-base64url",
        segment: segmentName,
        strippedBearer,
        message: `${label} segment is not valid Base64URL: ${bytesResult.error}`,
      },
    };
  }

  const utf8Result = decodeUtf8(bytesResult.value);
  if (!utf8Result.ok) {
    return {
      ok: false,
      error: {
        kind: "invalid-utf8",
        segment: segmentName,
        strippedBearer,
        message: `${label} segment is not valid UTF-8: ${utf8Result.error}`,
      },
    };
  }

  const parsed = parseJson(utf8Result.value);
  if (!parsed.ok) {
    return {
      ok: false,
      error: {
        kind: "invalid-json",
        segment: segmentName,
        strippedBearer,
        message: `${label} segment is not valid JSON: ${parsed.error.message}`,
      },
    };
  }

  if (!isJsonObject(parsed.value)) {
    return {
      ok: false,
      error: {
        kind: "invalid-object",
        segment: segmentName,
        strippedBearer,
        message: `${label} segment must decode to a JSON object.`,
      },
    };
  }

  return {
    ok: true,
    rawJson: utf8Result.value,
    formattedJson: formatJsonText(utf8Result.value, 2),
    value: parsed.value,
  };
}

export function decodeJwt(input: string, nowMs: number = Date.now()): JwtDecodeResult {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      error: {
        kind: "empty",
        strippedBearer: false,
        message: "Paste a JWT to inspect.",
      },
    };
  }

  let normalized = trimmed;
  let strippedBearer = false;
  if (BEARER_PREFIX_PATTERN.test(normalized)) {
    normalized = normalized.replace(BEARER_PREFIX_PATTERN, "").trim();
    strippedBearer = true;
    if (normalized.length === 0) {
      return {
        ok: false,
        error: {
          kind: "empty",
          strippedBearer: true,
          message: 'Found a "Bearer" prefix, but no JWT token followed it.',
        },
      };
    }
  }

  const parts = normalized.split(".");
  if (parts.length === 5) {
    return {
      ok: false,
      error: {
        kind: "jwe-unsupported",
        strippedBearer,
        message:
          "Encrypted JWT (JWE) detected (5 segments). JWE payloads are encrypted and cannot be inspected without the decryption key.",
      },
    };
  }

  if (parts.length !== 3) {
    const noun = parts.length === 1 ? "segment" : "segments";
    return {
      ok: false,
      error: {
        kind: "invalid-structure",
        strippedBearer,
        message: `Expected 3 dot-separated segments (header.payload.signature), found ${parts.length} ${noun}.`,
      },
    };
  }

  const headerSegment = parts[0] ?? "";
  const payloadSegment = parts[1] ?? "";
  const signatureSegment = parts[2] ?? "";

  const headerResult = decodeJsonObjectSegment(headerSegment, "header", strippedBearer);
  if (!headerResult.ok) return headerResult;

  const payloadResult = decodeJsonObjectSegment(payloadSegment, "payload", strippedBearer);
  if (!payloadResult.ok) return payloadResult;

  const signatureBytes = decodeBase64UrlToBytes(signatureSegment);
  if (!signatureBytes.ok) {
    return {
      ok: false,
      error: {
        kind: "invalid-base64url",
        segment: "signature",
        strippedBearer,
        message: `Signature segment is not valid Base64URL: ${signatureBytes.error}`,
      },
    };
  }

  const metadata = extractHeaderMetadata(headerResult.value);
  const claims = inspectJwtClaims(payloadResult.value, nowMs);
  const isEmptySignature = signatureSegment.length === 0;

  const warnings: JwtWarning[] = [
    {
      code: "signature-not-verified",
      severity: "info",
      message:
        "Signature is not verified. Never trust unverified claims for authentication or authorization decisions.",
    },
  ];

  if (metadata.alg?.toLowerCase() === "none") {
    warnings.push({
      code: "alg-none",
      severity: "danger",
      message:
        'Unsecured JWT: header specifies "alg": "none". This token has no cryptographic signature.',
    });
  }

  if (isEmptySignature) {
    warnings.push({
      code: "empty-signature",
      severity: "warning",
      message: "Signature segment is empty. This token carries no signature bytes.",
    });
  }

  if (strippedBearer) {
    warnings.push({
      code: "bearer-stripped",
      severity: "info",
      message: 'Stripped leading "Bearer " prefix before decoding.',
    });
  }

  return {
    ok: true,
    value: {
      rawToken: normalized,
      strippedBearer,
      segments: {
        header: headerSegment,
        payload: payloadSegment,
        signature: signatureSegment,
      },
      header: {
        rawJson: headerResult.rawJson,
        formattedJson: headerResult.formattedJson,
        value: headerResult.value,
        metadata,
      },
      payload: {
        rawJson: payloadResult.rawJson,
        formattedJson: payloadResult.formattedJson,
        value: payloadResult.value,
      },
      claims,
      signature: {
        raw: signatureSegment,
        byteLength: signatureBytes.value.length,
        hex: bytesToHex(signatureBytes.value),
        isEmpty: isEmptySignature,
      },
      warnings,
    },
  };
}
