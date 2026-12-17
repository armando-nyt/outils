import type { JsonValue } from "../json/index.js";
import type {
  JwtClaimsSummary,
  JwtHeaderMetadata,
  JwtRegisteredClaim,
  JwtTimeClaim,
  JwtTimeStatus,
} from "./types.js";

const ALGORITHM_DESCRIPTIONS: Record<string, string> = {
  HS256: "HMAC using SHA-256",
  HS384: "HMAC using SHA-384",
  HS512: "HMAC using SHA-512",
  RS256: "RSASSA-PKCS1-v1_5 using SHA-256",
  RS384: "RSASSA-PKCS1-v1_5 using SHA-384",
  RS512: "RSASSA-PKCS1-v1_5 using SHA-512",
  ES256: "ECDSA using P-256 and SHA-256",
  ES384: "ECDSA using P-384 and SHA-384",
  ES512: "ECDSA using P-521 and SHA-512",
  ES256K: "ECDSA using secp256k1 and SHA-256",
  PS256: "RSASSA-PSS using SHA-256 and MGF1 with SHA-256",
  PS384: "RSASSA-PSS using SHA-384 and MGF1 with SHA-384",
  PS512: "RSASSA-PSS using SHA-512 and MGF1 with SHA-512",
  EdDSA: "Edwards-curve Digital Signature Algorithm",
  none: "Unsecured JWT (no digital signature or MAC)",
};

const REGISTERED_CLAIM_META: Record<
  JwtRegisteredClaim["key"],
  { label: string; description: string }
> = {
  iss: { label: "Issuer", description: "Principal that issued the JWT" },
  sub: { label: "Subject", description: "Principal that is the subject of the JWT" },
  aud: { label: "Audience", description: "Intended recipient(s) of the JWT" },
  exp: {
    label: "Expiration Time",
    description: "Time on or after which the JWT must not be accepted",
  },
  nbf: { label: "Not Before", description: "Time before which the JWT must not be accepted" },
  iat: { label: "Issued At", description: "Time at which the JWT was issued" },
  jti: { label: "JWT ID", description: "Unique identifier for the JWT" },
};

const MAX_DATE_MS = 8.64e15;

export function describeAlgorithm(alg: string): string {
  if (alg.toLowerCase() === "none") {
    return ALGORITHM_DESCRIPTIONS.none ?? "Unsecured JWT";
  }
  return ALGORITHM_DESCRIPTIONS[alg] ?? `Custom or unrecognized algorithm (${alg})`;
}

export function extractHeaderMetadata(header: Record<string, JsonValue>): JwtHeaderMetadata {
  const alg = typeof header.alg === "string" ? header.alg : null;
  const typ = typeof header.typ === "string" ? header.typ : null;
  const kid = typeof header.kid === "string" ? header.kid : null;

  return {
    alg,
    algDescription: alg !== null ? describeAlgorithm(alg) : null,
    typ,
    kid,
  };
}

export function formatRelativeTime(targetMs: number, nowMs: number): string {
  const diffMs = targetMs - nowMs;
  const absSeconds = Math.floor(Math.abs(diffMs) / 1000);

  if (absSeconds < 1) {
    return "just now";
  }

  let value: number;
  let unit: string;

  if (absSeconds < 60) {
    value = absSeconds;
    unit = "second";
  } else if (absSeconds < 3600) {
    value = Math.floor(absSeconds / 60);
    unit = "minute";
  } else if (absSeconds < 86400) {
    value = Math.floor(absSeconds / 3600);
    unit = "hour";
  } else if (absSeconds < 86400 * 30) {
    value = Math.floor(absSeconds / 86400);
    unit = "day";
  } else if (absSeconds < 86400 * 365) {
    value = Math.floor(absSeconds / (86400 * 30));
    unit = "month";
  } else {
    value = Math.floor(absSeconds / (86400 * 365));
    unit = "year";
  }

  const plural = value === 1 ? unit : `${unit}s`;
  return diffMs >= 0 ? `in ${value} ${plural}` : `${value} ${plural} ago`;
}

function parseTimeClaim(
  claim: "exp" | "nbf" | "iat",
  raw: JsonValue | undefined,
  nowMs: number,
): JwtTimeClaim | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return null;
  }

  const epochMs = raw * 1000;
  if (!Number.isFinite(epochMs) || Math.abs(epochMs) > MAX_DATE_MS) {
    return null;
  }

  const date = new Date(epochMs);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return {
    claim,
    rawSeconds: raw,
    epochMs,
    utcIso: date.toISOString(),
    relative: formatRelativeTime(epochMs, nowMs),
  };
}

function formatClaimDisplayValue(value: JsonValue): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((item) => typeof item === "string")) {
    return value.join(", ");
  }
  return JSON.stringify(value);
}

export function inspectJwtClaims(
  payload: Record<string, JsonValue>,
  nowMs: number,
): JwtClaimsSummary {
  const exp = parseTimeClaim("exp", payload.exp, nowMs);
  const nbf = parseTimeClaim("nbf", payload.nbf, nowMs);
  const iat = parseTimeClaim("iat", payload.iat, nowMs);

  let timeStatus: JwtTimeStatus;
  if (exp !== null && nowMs >= exp.epochMs) {
    timeStatus = "expired";
  } else if (nbf !== null && nowMs < nbf.epochMs) {
    timeStatus = "not-yet-valid";
  } else if (exp !== null || nbf !== null) {
    timeStatus = "valid";
  } else {
    timeStatus = "no-time-claims";
  }

  const timeClaims: Partial<Record<"exp" | "nbf" | "iat", JwtTimeClaim>> = {
    ...(exp ? { exp } : {}),
    ...(nbf ? { nbf } : {}),
    ...(iat ? { iat } : {}),
  };

  const orderedKeys: Array<JwtRegisteredClaim["key"]> = [
    "iss",
    "sub",
    "aud",
    "exp",
    "nbf",
    "iat",
    "jti",
  ];

  const registered: JwtRegisteredClaim[] = [];
  for (const key of orderedKeys) {
    if (!Object.hasOwn(payload, key)) continue;
    const rawValue = payload[key];
    if (rawValue === undefined) continue;

    const meta = REGISTERED_CLAIM_META[key];
    const time = key === "exp" || key === "nbf" || key === "iat" ? timeClaims[key] : undefined;

    registered.push({
      key,
      label: meta.label,
      description: meta.description,
      displayValue: time ? time.utcIso : formatClaimDisplayValue(rawValue),
      ...(time ? { time } : {}),
    });
  }

  return {
    timeStatus,
    exp,
    nbf,
    iat,
    registered,
  };
}
