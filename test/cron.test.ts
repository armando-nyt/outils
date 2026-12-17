import { describe, expect, test } from "vitest";
import {
  CRON_NICKNAMES,
  describeCron,
  getNextRuns,
  interpretCron,
  matchesCronDate,
  parseCron,
} from "../src/cron/index.js";

describe("parseCron", () => {
  test("parses standard 5-field expression with wildcards, ranges, lists, and steps", () => {
    const result = parseCron("*/15 9-17 1,15 JAN-MAR 1-5");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.nickname).toBeNull();
    expect(result.value.expandedExpression).toBe("*/15 9-17 1,15 JAN-MAR 1-5");
    expect(result.value.fields.minute.values).toEqual([0, 15, 30, 45]);
    expect(result.value.fields.hour.values).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect(result.value.fields.dayOfMonth.values).toEqual([1, 15]);
    expect(result.value.fields.month.values).toEqual([1, 2, 3]);
    expect(result.value.fields.dayOfWeek.values).toEqual([1, 2, 3, 4, 5]);
    expect(result.value.bothDayFieldsRestricted).toBe(true);
    expect(result.value.dayRestrictionNote).toContain("OR");
  });

  test("parses all standard @-nicknames case-insensitively", () => {
    for (const [nickname, expanded] of Object.entries(CRON_NICKNAMES)) {
      const result = parseCron(nickname.toUpperCase());
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.value.nickname).toBe(nickname);
      expect(result.value.expandedExpression).toBe(expanded);
    }
  });

  test("supports case-insensitive month and day-of-week names", () => {
    const result = parseCron("0 12 * jan,Jun,dEc mon,WeD,fRi");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.fields.month.values).toEqual([1, 6, 12]);
    expect(result.value.fields.dayOfWeek.values).toEqual([1, 3, 5]);
  });

  test("treats both 0 and 7 as Sunday in day-of-week", () => {
    const zero = parseCron("0 0 * * 0");
    const seven = parseCron("0 0 * * 7");
    const sun = parseCron("0 0 * * SUN");
    const rangeWithSeven = parseCron("0 0 * * 5-7");

    expect(zero.ok && seven.ok && sun.ok && rangeWithSeven.ok).toBe(true);
    if (!zero.ok || !seven.ok || !sun.ok || !rangeWithSeven.ok) return;

    expect(zero.value.fields.dayOfWeek.values).toEqual([0]);
    expect(seven.value.fields.dayOfWeek.values).toEqual([0]);
    expect(sun.value.fields.dayOfWeek.values).toEqual([0]);
    expect(rangeWithSeven.value.fields.dayOfWeek.values).toEqual([0, 5, 6]);
  });

  test("supports a-b/n and a/n step forms", () => {
    const result = parseCron("5/20 2-10/3 * * *");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.fields.minute.values).toEqual([5, 25, 45]);
    expect(result.value.fields.hour.values).toEqual([2, 5, 8]);
  });

  test("flags bothDayFieldsRestricted only when neither DOM nor DOW is *", () => {
    const neither = parseCron("0 9 * * *");
    const domOnly = parseCron("0 9 15 * *");
    const dowOnly = parseCron("0 9 * * 5");
    const both = parseCron("0 9 15 * 5");

    expect(neither.ok && domOnly.ok && dowOnly.ok && both.ok).toBe(true);
    if (!neither.ok || !domOnly.ok || !dowOnly.ok || !both.ok) return;

    expect(neither.value.bothDayFieldsRestricted).toBe(false);
    expect(domOnly.value.bothDayFieldsRestricted).toBe(false);
    expect(dowOnly.value.bothDayFieldsRestricted).toBe(false);
    expect(both.value.bothDayFieldsRestricted).toBe(true);
    expect(both.value.dayRestrictionNote).not.toBeNull();
  });

  test("returns clear validation errors for invalid inputs", () => {
    const empty = parseCron("   ");
    expect(empty.ok).toBe(false);

    const tooFew = parseCron("0 9 * *");
    expect(tooFew.ok).toBe(false);
    if (!tooFew.ok) expect(tooFew.error).toContain("Expected 5 fields");

    const sixFields = parseCron("0 0 9 * * 1-5");
    expect(sixFields.ok).toBe(false);
    if (!sixFields.ok) expect(sixFields.error).toContain("6");

    const outOfRange = parseCron("60 * * * *");
    expect(outOfRange.ok).toBe(false);
    if (!outOfRange.ok) {
      expect(outOfRange.field).toBe("minute");
      expect(outOfRange.error).toContain("out of range");
    }

    const zeroDom = parseCron("0 0 0 * *");
    expect(zeroDom.ok).toBe(false);
    if (!zeroDom.ok) expect(zeroDom.field).toBe("dayOfMonth");

    const stepZero = parseCron("*/0 * * * *");
    expect(stepZero.ok).toBe(false);
    if (!stepZero.ok) expect(stepZero.error).toContain("greater than 0");

    const negativeStep = parseCron("*/-5 * * * *");
    expect(negativeStep.ok).toBe(false);

    const reversedRange = parseCron("0 17-9 * * *");
    expect(reversedRange.ok).toBe(false);
    if (!reversedRange.ok) {
      expect(reversedRange.field).toBe("hour");
      expect(reversedRange.error).toContain("Reversed range");
    }

    const invalidMonthName = parseCron("0 0 1 FOO *");
    expect(invalidMonthName.ok).toBe(false);
    if (!invalidMonthName.ok) expect(invalidMonthName.field).toBe("month");

    const reboot = parseCron("@reboot");
    expect(reboot.ok).toBe(false);
    if (!reboot.ok) expect(reboot.error).toContain("@reboot");

    const unknownNickname = parseCron("@biweekly");
    expect(unknownNickname.ok).toBe(false);
    if (!unknownNickname.ok) expect(unknownNickname.error).toContain("Unknown cron nickname");

    const nicknameWithExtra = parseCron("@daily 0");
    expect(nicknameWithExtra.ok).toBe(false);

    const emptyListItem = parseCron("1,,2 * * * *");
    expect(emptyListItem.ok).toBe(false);
  });
});

describe("describeCron", () => {
  test("produces clear English descriptions for common schedules", () => {
    const cases: readonly [string, string][] = [
      ["* * * * *", "Every minute"],
      ["*/5 * * * *", "Every 5 minutes"],
      ["0 * * * *", "Every hour, at minute 0"],
      ["0 0 * * *", "At 00:00, every day"],
      ["0 9 * * 1-5", "At 09:00, Monday through Friday"],
      ["0 0 1 * *", "At 00:00, on day 1 of the month"],
      ["0 0 1 1 *", "At 00:00, on day 1 of the month, in January"],
      ["@weekly", "At 00:00, on Sunday"],
      ["30 14 15 * 5", "At 14:30, on day 15 of the month, or on Friday"],
    ];

    for (const [expr, expected] of cases) {
      const parsed = parseCron(expr);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) continue;
      expect(describeCron(parsed.value)).toBe(expected);
    }
  });
});

describe("getNextRuns", () => {
  test("computes deterministic upcoming UTC runs strictly after fromDate", () => {
    const parsed = parseCron("0 9 * * 1-5");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // 2025-01-03 is a Friday at 09:00:00 UTC — next run should be Monday 2025-01-06 09:00 UTC
    const fromDate = new Date("2025-01-03T09:00:00.000Z");
    const result = getNextRuns(parsed.value, { count: 3, fromDate, timezone: "utc" });

    expect(result.exhausted).toBe(false);
    expect(result.note).toBeNull();
    expect(result.runs.map((d) => d.toISOString())).toEqual([
      "2025-01-06T09:00:00.000Z",
      "2025-01-07T09:00:00.000Z",
      "2025-01-08T09:00:00.000Z",
    ]);
  });

  test("applies POSIX OR semantics when both day-of-month and day-of-week are restricted", () => {
    const parsed = parseCron("0 12 15 * 1");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // January 2025: Mondays are Jan 6, 13, 20, 27; day 15 is Wednesday Jan 15.
    const fromDate = new Date("2025-01-01T00:00:00.000Z");
    const result = getNextRuns(parsed.value, { count: 4, fromDate, timezone: "utc" });

    expect(result.runs.map((d) => d.toISOString())).toEqual([
      "2025-01-06T12:00:00.000Z",
      "2025-01-13T12:00:00.000Z",
      "2025-01-15T12:00:00.000Z",
      "2025-01-20T12:00:00.000Z",
    ]);
  });

  test("handles leap-day schedules (Feb 29)", () => {
    const parsed = parseCron("0 0 29 2 *");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const fromDate = new Date("2025-01-01T00:00:00.000Z");
    const result = getNextRuns(parsed.value, { count: 3, fromDate, timezone: "utc" });

    expect(result.exhausted).toBe(false);
    expect(result.runs.map((d) => d.toISOString())).toEqual([
      "2028-02-29T00:00:00.000Z",
      "2032-02-29T00:00:00.000Z",
      "2036-02-29T00:00:00.000Z",
    ]);
  });

  test("guards against impossible schedules (Feb 30) without hanging", () => {
    const parsed = parseCron("0 0 30 2 *");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const fromDate = new Date("2025-01-01T00:00:00.000Z");
    const result = getNextRuns(parsed.value, { count: 10, fromDate, timezone: "utc" });

    expect(result.runs).toEqual([]);
    expect(result.exhausted).toBe(true);
    expect(result.note).toContain("No matching dates");
  });

  test("matchesCronDate agrees with computed runs in local timezone", () => {
    const result = interpretCron("*/15 * * * *", {
      count: 5,
      fromDate: new Date("2025-06-15T10:07:30.000Z"),
      timezone: "local",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.nextRuns.runs).toHaveLength(5);
    for (const run of result.value.nextRuns.runs) {
      expect(matchesCronDate(result.value.parsed, run, "local")).toBe(true);
    }
  });
});
