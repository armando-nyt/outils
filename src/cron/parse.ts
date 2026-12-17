import { describeField } from "./describe.js";
import type {
  CronFieldName,
  CronFieldSpec,
  CronNickname,
  CronParseResult,
  ParsedCronField,
} from "./types.js";

export const CRON_NICKNAMES: Readonly<Record<CronNickname, string>> = {
  "@yearly": "0 0 1 1 *",
  "@annually": "0 0 1 1 *",
  "@monthly": "0 0 1 * *",
  "@weekly": "0 0 * * 0",
  "@daily": "0 0 * * *",
  "@midnight": "0 0 * * *",
  "@hourly": "0 * * * *",
};

const FIELD_SPECS: readonly [
  CronFieldSpec,
  CronFieldSpec,
  CronFieldSpec,
  CronFieldSpec,
  CronFieldSpec,
] = [
  {
    name: "minute",
    label: "Minute",
    min: 0,
    max: 59,
    inputMax: 59,
    rangeLabel: "0–59",
  },
  {
    name: "hour",
    label: "Hour",
    min: 0,
    max: 23,
    inputMax: 23,
    rangeLabel: "0–23",
  },
  {
    name: "dayOfMonth",
    label: "Day of month",
    min: 1,
    max: 31,
    inputMax: 31,
    rangeLabel: "1–31",
  },
  {
    name: "month",
    label: "Month",
    min: 1,
    max: 12,
    inputMax: 12,
    rangeLabel: "1–12 (JAN–DEC)",
  },
  {
    name: "dayOfWeek",
    label: "Day of week",
    min: 0,
    max: 6,
    inputMax: 7,
    rangeLabel: "0–7 (SUN–SAT)",
  },
];

const MONTH_ALIASES: Readonly<Record<string, number>> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
};

const DAY_OF_WEEK_ALIASES: Readonly<Record<string, number>> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

const POS_INT_RE = /^\d+$/;

const DAY_RESTRICTION_NOTE =
  "Both day-of-month and day-of-week are specified. Under POSIX cron rules, the job runs when either condition matches (OR), not only when both match.";

type AtomResult =
  { readonly ok: true; readonly value: number } | { readonly ok: false; readonly error: string };

function parseAtom(token: string, spec: CronFieldSpec): AtomResult {
  if (token.length === 0) {
    return {
      ok: false,
      error: `Empty value in ${spec.label} field.`,
    };
  }

  if (POS_INT_RE.test(token)) {
    const num = Number(token);
    if (!Number.isSafeInteger(num) || num < spec.min || num > spec.inputMax) {
      return {
        ok: false,
        error: `Value "${token}" in ${spec.label} is out of range (allowed: ${spec.rangeLabel}).`,
      };
    }
    return { ok: true, value: num };
  }

  const upper = token.toUpperCase();
  if (spec.name === "month") {
    const mapped = MONTH_ALIASES[upper];
    if (mapped !== undefined) {
      return { ok: true, value: mapped };
    }
    return {
      ok: false,
      error: `Invalid value "${token}" in ${spec.label}. Expected an integer 1–12 or month name (JAN–DEC).`,
    };
  }

  if (spec.name === "dayOfWeek") {
    const mapped = DAY_OF_WEEK_ALIASES[upper];
    if (mapped !== undefined) {
      return { ok: true, value: mapped };
    }
    return {
      ok: false,
      error: `Invalid value "${token}" in ${spec.label}. Expected an integer 0–7 or weekday name (SUN–SAT).`,
    };
  }

  return {
    ok: false,
    error: `Invalid value "${token}" in ${spec.label} (allowed: ${spec.rangeLabel}).`,
  };
}

type FieldParseResult =
  | { readonly ok: true; readonly value: ParsedCronField }
  | { readonly ok: false; readonly error: string; readonly field: CronFieldName };

function parseField(raw: string, spec: CronFieldSpec): FieldParseResult {
  const segments = raw.split(",");
  const matched = new Set<number>();

  for (const segment of segments) {
    if (segment.length === 0) {
      return {
        ok: false,
        field: spec.name,
        error: `Empty list item in ${spec.label} field ("${raw}").`,
      };
    }

    const slashParts = segment.split("/");
    if (slashParts.length > 2) {
      return {
        ok: false,
        field: spec.name,
        error: `Invalid step syntax "${segment}" in ${spec.label} field.`,
      };
    }

    const base = slashParts[0] ?? "";
    const stepStr = slashParts[1];
    let step = 1;

    if (stepStr !== undefined) {
      if (!POS_INT_RE.test(stepStr)) {
        return {
          ok: false,
          field: spec.name,
          error: `Invalid step "${stepStr}" in ${spec.label} field: step must be a positive integer.`,
        };
      }
      step = Number(stepStr);
      if (!Number.isSafeInteger(step) || step <= 0) {
        return {
          ok: false,
          field: spec.name,
          error: `Invalid step "${stepStr}" in ${spec.label} field: step must be greater than 0.`,
        };
      }
    }

    let rangeStart: number;
    let rangeEnd: number;

    if (base === "*") {
      rangeStart = spec.min;
      rangeEnd = spec.max;
    } else if (base.includes("-")) {
      const bounds = base.split("-");
      if (bounds.length !== 2) {
        return {
          ok: false,
          field: spec.name,
          error: `Invalid range "${base}" in ${spec.label} field.`,
        };
      }
      const startToken = bounds[0] ?? "";
      const endToken = bounds[1] ?? "";
      if (startToken.length === 0 || endToken.length === 0) {
        return {
          ok: false,
          field: spec.name,
          error: `Incomplete range "${base}" in ${spec.label} field.`,
        };
      }
      const startAtom = parseAtom(startToken, spec);
      if (!startAtom.ok) {
        return { ok: false, field: spec.name, error: startAtom.error };
      }
      const endAtom = parseAtom(endToken, spec);
      if (!endAtom.ok) {
        return { ok: false, field: spec.name, error: endAtom.error };
      }
      if (startAtom.value > endAtom.value) {
        return {
          ok: false,
          field: spec.name,
          error: `Reversed range "${base}" in ${spec.label} field: start (${startAtom.value}) must not exceed end (${endAtom.value}).`,
        };
      }
      rangeStart = startAtom.value;
      rangeEnd = endAtom.value;
    } else {
      const atom = parseAtom(base, spec);
      if (!atom.ok) {
        return { ok: false, field: spec.name, error: atom.error };
      }
      rangeStart = atom.value;
      rangeEnd = stepStr !== undefined ? Math.max(atom.value, spec.max) : atom.value;
    }

    for (let v = rangeStart; v <= rangeEnd; v += step) {
      const normalized = spec.name === "dayOfWeek" && v === 7 ? 0 : v;
      matched.add(normalized);
    }
  }

  const values = Array.from(matched).sort((a, b) => a - b);
  const isWildcard = raw === "*";
  const description = describeField(spec.name, raw, isWildcard, values);

  return {
    ok: true,
    value: {
      name: spec.name,
      label: spec.label,
      raw,
      rangeLabel: spec.rangeLabel,
      min: spec.min,
      max: spec.max,
      isWildcard,
      values,
      description,
    },
  };
}

function isCronNickname(value: string): value is CronNickname {
  return Object.hasOwn(CRON_NICKNAMES, value);
}

export function parseCron(input: string): CronParseResult {
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      error: "Enter a 5-field cron expression (e.g. 0 9 * * 1-5) or a @nickname (e.g. @daily).",
    };
  }

  const tokens = trimmed.split(/\s+/);
  let nickname: CronNickname | null = null;
  let fieldTokens: string[];

  const firstToken = tokens[0] ?? "";
  if (firstToken.startsWith("@")) {
    const lower = firstToken.toLowerCase();
    if (lower === "@reboot") {
      return {
        ok: false,
        error:
          '"@reboot" is an event-based trigger rather than a recurring calendar schedule, and has no 5-field equivalent.',
      };
    }
    if (!isCronNickname(lower)) {
      const supported = Object.keys(CRON_NICKNAMES).join(", ");
      return {
        ok: false,
        error: `Unknown cron nickname "${firstToken}". Supported nicknames: ${supported}.`,
      };
    }
    if (tokens.length > 1) {
      return {
        ok: false,
        error: `Cron nickname "${lower}" does not accept additional fields.`,
      };
    }
    nickname = lower;
    fieldTokens = CRON_NICKNAMES[lower].split(" ");
  } else {
    if (tokens.length === 6) {
      return {
        ok: false,
        error:
          "Expected 5 fields (minute hour day-of-month month day-of-week), but found 6. Standard POSIX cron does not include a seconds or year field.",
      };
    }
    if (tokens.length !== 5) {
      return {
        ok: false,
        error: `Expected 5 fields (minute hour day-of-month month day-of-week), but found ${tokens.length}.`,
      };
    }
    fieldTokens = tokens;
  }

  const parsedFields: ParsedCronField[] = [];
  for (let i = 0; i < 5; i++) {
    const spec = FIELD_SPECS[i];
    const token = fieldTokens[i];
    if (!spec || token === undefined) {
      return { ok: false, error: "Unexpected cron field parsing state." };
    }
    const result = parseField(token, spec);
    if (!result.ok) {
      return result;
    }
    parsedFields.push(result.value);
  }

  const [minute, hour, dayOfMonth, month, dayOfWeek] = parsedFields as [
    ParsedCronField,
    ParsedCronField,
    ParsedCronField,
    ParsedCronField,
    ParsedCronField,
  ];

  const bothDayFieldsRestricted = !dayOfMonth.isWildcard && !dayOfWeek.isWildcard;

  return {
    ok: true,
    value: {
      expression: trimmed,
      nickname,
      expandedExpression: fieldTokens.join(" "),
      fields: {
        minute,
        hour,
        dayOfMonth,
        month,
        dayOfWeek,
      },
      fieldList: [minute, hour, dayOfMonth, month, dayOfWeek],
      bothDayFieldsRestricted,
      dayRestrictionNote: bothDayFieldsRestricted ? DAY_RESTRICTION_NOTE : null,
    },
  };
}
