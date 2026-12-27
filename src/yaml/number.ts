const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/;
/** YAML 1.1 can write 90.5 as 1:30.5, in base 60. */
const BASE_60 = /^([-+]?)(\d+(?::\d+)+)\.(\d*)$/;
const DECIMAL = /^([-+]?)(\d*)\.?(\d*)([eE][-+]?\d+)?$/;

/**
 * Writes a JSON number as YAML. YAML 1.1 tools such as PyYAML read an exponent
 * as text unless the number has a point and the exponent has a sign.
 */
export function toYamlNumber(source: string): string {
  return source.replace(
    /^(-?\d+)(\.\d+)?([eE])([-+]?)(\d+)$/,
    (_, whole, fraction = ".0", e, sign, exponent) =>
      `${whole}${fraction}${e}${sign || "+"}${exponent}`,
  );
}

/**
 * Writes a YAML number as JSON from its source text, because a JavaScript
 * number would round long ones. Returns null for infinity and "not a number".
 */
export function toJsonNumber(value: number | bigint, source: string): string | null {
  if (JSON_NUMBER.test(source)) return source;
  // Whole numbers, also those written as hex or octal.
  if (typeof value === "bigint") return String(value);
  const digitsOnly = source.replaceAll("_", "");
  const base60 = BASE_60.exec(digitsOnly);
  if (base60) {
    const [, sign, whole = "", fraction] = base60;
    // Only the last part has a fraction, so its digits stay as they are.
    const total = whole.split(":").reduce((sum, part) => sum * 60n + BigInt(part), 0n);
    return `${sign === "-" ? "-" : ""}${total}${fraction ? `.${fraction}` : ""}`;
  }
  const match = DECIMAL.exec(digitsOnly);
  if (match) {
    const [, sign, whole = "", fraction, exponent = ""] = match;
    const digits = whole.replace(/^0+(?=\d)/, "") || "0";
    return `${sign === "-" ? "-" : ""}${digits}${fraction ? `.${fraction}` : ""}${exponent}`;
  }
  return Number.isFinite(value) ? String(value) : null;
}
