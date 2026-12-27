const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/;
const DECIMAL = /^([-+]?)(\d*)\.?(\d*)([eE][-+]?\d+)?$/;

/**
 * Writes a YAML number as JSON from its source text, because a JavaScript
 * number would round long ones. Returns null for infinity and "not a number".
 */
export function toJsonNumber(value: number | bigint, source: string): string | null {
  if (JSON_NUMBER.test(source)) return source;
  // Whole numbers, also those written as hex or octal.
  if (typeof value === "bigint") return String(value);
  const match = DECIMAL.exec(source.replaceAll("_", ""));
  if (match) {
    const [, sign, whole = "", fraction, exponent = ""] = match;
    const digits = whole.replace(/^0+(?=\d)/, "") || "0";
    return `${sign === "-" ? "-" : ""}${digits}${fraction ? `.${fraction}` : ""}${exponent}`;
  }
  return Number.isFinite(value) ? String(value) : null;
}
