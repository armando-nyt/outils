import type { JsonValue } from "../json/index.js";

export type Base64UrlResult<T> = { ok: true; value: T } | { ok: false; error: string };

export type JwtSegmentName = "header" | "payload" | "signature";

export type JwtDecodeErrorKind =
  | "empty"
  | "jwe-unsupported"
  | "invalid-structure"
  | "invalid-base64url"
  | "invalid-utf8"
  | "invalid-json"
  | "invalid-object";

export type JwtDecodeError = {
  kind: JwtDecodeErrorKind;
  message: string;
  segment?: JwtSegmentName;
  strippedBearer: boolean;
};

export type JwtTimeStatus = "valid" | "expired" | "not-yet-valid" | "no-time-claims";

export type JwtTimeClaim = {
  claim: "exp" | "nbf" | "iat";
  rawSeconds: number;
  epochMs: number;
  utcIso: string;
  relative: string;
};

export type JwtRegisteredClaim = {
  key: "iss" | "sub" | "aud" | "exp" | "nbf" | "iat" | "jti";
  label: string;
  description: string;
  displayValue: string;
  time?: JwtTimeClaim;
};

export type JwtHeaderMetadata = {
  alg: string | null;
  algDescription: string | null;
  typ: string | null;
  kid: string | null;
};

export type JwtWarningCode =
  "signature-not-verified" | "alg-none" | "empty-signature" | "bearer-stripped";

export type JwtWarningSeverity = "info" | "warning" | "danger";

export type JwtWarning = {
  code: JwtWarningCode;
  severity: JwtWarningSeverity;
  message: string;
};

export type JwtSignatureInfo = {
  raw: string;
  byteLength: number;
  hex: string;
  isEmpty: boolean;
};

export type JwtClaimsSummary = {
  timeStatus: JwtTimeStatus;
  exp: JwtTimeClaim | null;
  nbf: JwtTimeClaim | null;
  iat: JwtTimeClaim | null;
  registered: JwtRegisteredClaim[];
};

export type DecodedJwt = {
  rawToken: string;
  strippedBearer: boolean;
  segments: {
    header: string;
    payload: string;
    signature: string;
  };
  header: {
    rawJson: string;
    formattedJson: string;
    value: Record<string, JsonValue>;
    metadata: JwtHeaderMetadata;
  };
  payload: {
    rawJson: string;
    formattedJson: string;
    value: Record<string, JsonValue>;
  };
  claims: JwtClaimsSummary;
  signature: JwtSignatureInfo;
  warnings: JwtWarning[];
};

export type JwtDecodeResult =
  { ok: true; value: DecodedJwt } | { ok: false; error: JwtDecodeError };
