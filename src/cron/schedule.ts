import type { CronTimezone, NextRunsOptions, NextRunsResult, ParsedCron } from "./types.js";

const DEFAULT_COUNT = 10;
const MAX_ITERATIONS = 100_000;
const NO_MATCH_SEARCH_YEARS = 40;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function dayOfWeekFor(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function nextInSorted(values: readonly number[], target: number): number | null {
  for (const value of values) {
    if (value >= target) return value;
  }
  return null;
}

function matchesDay(
  parsed: ParsedCron,
  domSet: ReadonlySet<number>,
  dowSet: ReadonlySet<number>,
  day: number,
  dow: number,
): boolean {
  if (parsed.bothDayFieldsRestricted) {
    return domSet.has(day) || dowSet.has(dow);
  }
  if (!parsed.fields.dayOfMonth.isWildcard) {
    return domSet.has(day);
  }
  if (!parsed.fields.dayOfWeek.isWildcard) {
    return dowSet.has(dow);
  }
  return true;
}

export function matchesCronDate(
  parsed: ParsedCron,
  date: Date,
  timezone: CronTimezone = "local",
): boolean {
  if (!Number.isFinite(date.getTime())) return false;

  const minute = timezone === "utc" ? date.getUTCMinutes() : date.getMinutes();
  const hour = timezone === "utc" ? date.getUTCHours() : date.getHours();
  const day = timezone === "utc" ? date.getUTCDate() : date.getDate();
  const month = (timezone === "utc" ? date.getUTCMonth() : date.getMonth()) + 1;
  const dow = timezone === "utc" ? date.getUTCDay() : date.getDay();

  const minuteSet = new Set(parsed.fields.minute.values);
  const hourSet = new Set(parsed.fields.hour.values);
  const domSet = new Set(parsed.fields.dayOfMonth.values);
  const monthSet = new Set(parsed.fields.month.values);
  const dowSet = new Set(parsed.fields.dayOfWeek.values);

  return (
    minuteSet.has(minute) &&
    hourSet.has(hour) &&
    monthSet.has(month) &&
    matchesDay(parsed, domSet, dowSet, day, dow)
  );
}

export function getNextRuns(parsed: ParsedCron, options: NextRunsOptions = {}): NextRunsResult {
  const count = options.count ?? DEFAULT_COUNT;
  const fromDate = options.fromDate ?? new Date();
  const timezone: CronTimezone = options.timezone ?? "local";

  if (!Number.isFinite(fromDate.getTime())) {
    return {
      runs: [],
      exhausted: true,
      note: "Invalid reference date.",
    };
  }

  if (count <= 0) {
    return {
      runs: [],
      exhausted: false,
      note: null,
    };
  }

  const minutes = parsed.fields.minute.values;
  const hours = parsed.fields.hour.values;
  const months = parsed.fields.month.values;

  const firstMinute = minutes[0];
  const firstHour = hours[0];
  const firstMonth = months[0];

  if (firstMinute === undefined || firstHour === undefined || firstMonth === undefined) {
    return {
      runs: [],
      exhausted: true,
      note: "This schedule does not match any valid date.",
    };
  }

  const domSet = new Set(parsed.fields.dayOfMonth.values);
  const dowSet = new Set(parsed.fields.dayOfWeek.values);

  const fromMs = fromDate.getTime();
  const startMs = (Math.floor(fromMs / 60_000) + 1) * 60_000;
  const start = new Date(startMs);

  let year = timezone === "utc" ? start.getUTCFullYear() : start.getFullYear();
  let month = (timezone === "utc" ? start.getUTCMonth() : start.getMonth()) + 1;
  let day = timezone === "utc" ? start.getUTCDate() : start.getDate();
  let hour = timezone === "utc" ? start.getUTCHours() : start.getHours();
  let minute = timezone === "utc" ? start.getUTCMinutes() : start.getMinutes();

  const startYear = year;
  const noMatchLimitYear = startYear + NO_MATCH_SEARCH_YEARS;
  const maxYear = startYear + Math.min(400, Math.max(NO_MATCH_SEARCH_YEARS, count * 8 + 8));

  const runs: Date[] = [];
  let lastRunMs: number | null = null;
  let iterations = 0;

  while (runs.length < count && year <= maxYear && iterations < MAX_ITERATIONS) {
    iterations += 1;

    if (runs.length === 0 && year > noMatchLimitYear) {
      break;
    }

    // 1. Align month
    const nextMonth = nextInSorted(months, month);
    if (nextMonth === null) {
      year += 1;
      month = firstMonth;
      day = 1;
      hour = firstHour;
      minute = firstMinute;
      continue;
    }
    if (nextMonth !== month) {
      month = nextMonth;
      day = 1;
      hour = firstHour;
      minute = firstMinute;
      continue;
    }

    // 2. Validate day in month
    const maxDay = daysInMonth(year, month);
    if (day > maxDay) {
      month += 1;
      if (month > 12) {
        year += 1;
        month = 1;
      }
      day = 1;
      hour = firstHour;
      minute = firstMinute;
      continue;
    }

    // 3. Match day-of-month / day-of-week
    const dow = dayOfWeekFor(year, month, day);
    if (!matchesDay(parsed, domSet, dowSet, day, dow)) {
      day += 1;
      hour = firstHour;
      minute = firstMinute;
      continue;
    }

    // 4. Align hour
    const nextHour = nextInSorted(hours, hour);
    if (nextHour === null) {
      day += 1;
      hour = firstHour;
      minute = firstMinute;
      continue;
    }
    if (nextHour !== hour) {
      hour = nextHour;
      minute = firstMinute;
      continue;
    }

    // 5. Align minute
    const nextMinute = nextInSorted(minutes, minute);
    if (nextMinute === null) {
      hour += 1;
      minute = firstMinute;
      if (hour > 23) {
        day += 1;
        hour = firstHour;
      }
      continue;
    }
    minute = nextMinute;

    // 6. Construct candidate Date
    const candidate =
      timezone === "utc"
        ? new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0))
        : new Date(year, month - 1, day, hour, minute, 0, 0);

    const isExactLocalMatch =
      timezone === "utc" ||
      (candidate.getFullYear() === year &&
        candidate.getMonth() + 1 === month &&
        candidate.getDate() === day &&
        candidate.getHours() === hour &&
        candidate.getMinutes() === minute);

    const candidateMs = candidate.getTime();
    if (
      isExactLocalMatch &&
      candidateMs > fromMs &&
      (lastRunMs === null || candidateMs > lastRunMs)
    ) {
      runs.push(candidate);
      lastRunMs = candidateMs;
    }

    // Advance by 1 minute for next search step
    minute += 1;
    if (minute > 59) {
      minute = firstMinute;
      hour += 1;
      if (hour > 23) {
        hour = firstHour;
        day += 1;
      }
    }
  }

  const exhausted = runs.length < count;
  let note: string | null = null;

  if (runs.length === 0) {
    note = `No matching dates found within the next ${NO_MATCH_SEARCH_YEARS} years. This schedule may be impossible (for example, February 30).`;
  } else if (exhausted) {
    note = `Only ${runs.length} matching ${runs.length === 1 ? "run" : "runs"} found within the search window.`;
  }

  return {
    runs,
    exhausted,
    note,
  };
}
