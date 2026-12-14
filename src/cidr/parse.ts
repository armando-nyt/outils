export const IPV4_SPACE_SIZE = 4_294_967_296; // 2 ** 32
export const MAX_IPV4 = IPV4_SPACE_SIZE - 1; // 4,294,967,295

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

const OCTET_PATTERN = /^(0|[1-9]\d*)$/;
const PREFIX_PATTERN = /^(0|[1-9]\d*)$/;

export function parseIpv4(input: string): ParseResult<number> {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: "Enter an IPv4 address (for example, 192.168.1.10)." };
  }

  const parts = trimmed.split(".");
  if (parts.length !== 4) {
    return {
      ok: false,
      error: "IPv4 addresses must have exactly 4 octets separated by dots.",
    };
  }

  let value = 0;
  for (let i = 0; i < 4; i++) {
    const part = parts[i] ?? "";
    if (part.length === 0) {
      return { ok: false, error: `Octet ${i + 1} is empty.` };
    }
    if (/^0\d+$/.test(part)) {
      return {
        ok: false,
        error: `Octet ${i + 1} ("${part}") cannot have leading zeros.`,
      };
    }
    if (!OCTET_PATTERN.test(part)) {
      return {
        ok: false,
        error: `Octet ${i + 1} ("${part}") must be a decimal integer between 0 and 255.`,
      };
    }

    const octet = Number(part);
    if (octet > 255) {
      return {
        ok: false,
        error: `Octet ${i + 1} (${octet}) is out of range (0–255).`,
      };
    }

    value = value * 256 + octet;
  }

  return { ok: true, value };
}

export function parsePrefix(input: string | number): ParseResult<number> {
  if (typeof input === "number") {
    if (!Number.isInteger(input) || input < 0 || input > 32) {
      return { ok: false, error: "Prefix length must be an integer between 0 and 32." };
    }
    return { ok: true, value: input === 0 ? 0 : input };
  }

  const trimmed = input.trim();
  const normalized = trimmed.startsWith("/") ? trimmed.slice(1) : trimmed;

  if (normalized.length === 0) {
    return { ok: false, error: "Enter a prefix length between 0 and 32." };
  }
  if (/^0\d+$/.test(normalized)) {
    return { ok: false, error: `Prefix length ("${normalized}") cannot have leading zeros.` };
  }
  if (!PREFIX_PATTERN.test(normalized)) {
    return { ok: false, error: "Prefix length must be an integer between 0 and 32." };
  }

  const prefix = Number(normalized);
  if (prefix > 32) {
    return { ok: false, error: `Prefix length /${prefix} is out of range (0–32).` };
  }

  return { ok: true, value: prefix };
}

export function parseCidr(input: string): ParseResult<{ ip: number; prefix: number }> {
  const trimmed = input.trim();
  const slashIndex = trimmed.indexOf("/");
  if (slashIndex === -1 || trimmed.indexOf("/", slashIndex + 1) !== -1) {
    return {
      ok: false,
      error: "CIDR notation must be in the form address/prefix (for example, 192.168.1.0/24).",
    };
  }

  const ipResult = parseIpv4(trimmed.slice(0, slashIndex));
  if (!ipResult.ok) return ipResult;

  const prefixResult = parsePrefix(trimmed.slice(slashIndex + 1));
  if (!prefixResult.ok) return prefixResult;

  return { ok: true, value: { ip: ipResult.value, prefix: prefixResult.value } };
}

export function ipv4ToOctets(ip: number): [number, number, number, number] {
  assertValidIpv4Int(ip);
  const a = Math.floor(ip / 16_777_216) % 256;
  const b = Math.floor(ip / 65_536) % 256;
  const c = Math.floor(ip / 256) % 256;
  const d = ip % 256;
  return [a, b, c, d];
}

export function formatIpv4(ip: number): string {
  const [a, b, c, d] = ipv4ToOctets(ip);
  return `${a}.${b}.${c}.${d}`;
}

export function assertValidIpv4Int(ip: number): void {
  if (!Number.isInteger(ip) || ip < 0 || ip > MAX_IPV4) {
    throw new RangeError(`IPv4 integer must be an integer between 0 and ${MAX_IPV4}, got ${ip}`);
  }
}

export function assertValidPrefix(prefix: number): void {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new RangeError(`Prefix length must be an integer between 0 and 32, got ${prefix}`);
  }
}
