import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { describeCron, getNextRuns, matchesCronDate, parseCron } from "../src/cron/index.js";

function fieldExprArb(min: number, max: number): fc.Arbitrary<string> {
  const valueArb = fc.integer({ min, max });
  const stepArb = fc.integer({ min: 1, max: Math.max(1, max - min + 1) });
  const rangeArb = fc
    .tuple(valueArb, valueArb)
    .map(([a, b]) => (a <= b ? `${a}-${b}` : `${b}-${a}`));

  const segmentArb = fc.oneof(
    fc.constant("*"),
    stepArb.map((s) => `*/${s}`),
    valueArb.map(String),
    rangeArb,
    fc.tuple(rangeArb, stepArb).map(([r, s]) => `${r}/${s}`),
  );

  return fc.oneof(
    fc.constant("*"),
    segmentArb,
    fc.array(segmentArb, { minLength: 1, maxLength: 3 }).map((items) => items.join(",")),
  );
}

const validCronArb = fc
  .tuple(
    fieldExprArb(0, 59),
    fieldExprArb(0, 23),
    fieldExprArb(1, 28), // Keep DOM <= 28 so schedules are always satisfiable
    fieldExprArb(1, 12),
    fieldExprArb(0, 7),
  )
  .map((parts) => parts.join(" "));

const referenceDateArb = fc
  .integer({
    min: Date.UTC(2020, 0, 1, 0, 0, 0),
    max: Date.UTC(2035, 11, 31, 23, 59, 59),
  })
  .map((ms) => new Date(ms));

describe("cron property tests", () => {
  test("parseCron never throws on arbitrary input strings", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (input) => {
        const result = parseCron(input);
        expect(typeof result.ok).toBe("boolean");
        if (!result.ok) {
          expect(result.error.length).toBeGreaterThan(0);
        }
      }),
      { numRuns: 200 },
    );
  });

  test("generated valid expressions parse cleanly with sorted unique values and non-empty descriptions", () => {
    fc.assert(
      fc.property(validCronArb, (expr) => {
        const result = parseCron(expr);
        expect(result.ok).toBe(true);
        if (!result.ok) return;

        for (const field of result.value.fieldList) {
          expect(field.values.length).toBeGreaterThan(0);
          for (let i = 0; i < field.values.length; i++) {
            const val = field.values[i];
            if (val === undefined) continue;
            expect(val).toBeGreaterThanOrEqual(field.min);
            expect(val).toBeLessThanOrEqual(field.max);
            if (i > 0) {
              const prev = field.values[i - 1];
              if (prev !== undefined) {
                expect(val).toBeGreaterThan(prev);
              }
            }
          }
          expect(field.description.length).toBeGreaterThan(0);
        }

        expect(describeCron(result.value).length).toBeGreaterThan(0);
      }),
      { numRuns: 150 },
    );
  });

  test("all computed UTC runs strictly follow fromDate, are strictly increasing, and match the cron expression", () => {
    fc.assert(
      fc.property(validCronArb, referenceDateArb, (expr, fromDate) => {
        const parsed = parseCron(expr);
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;

        const { runs } = getNextRuns(parsed.value, {
          count: 5,
          fromDate,
          timezone: "utc",
        });

        expect(runs.length).toBe(5);

        let prevMs = fromDate.getTime();
        for (const run of runs) {
          const ms = run.getTime();
          expect(ms).toBeGreaterThan(prevMs);
          expect(run.getUTCSeconds()).toBe(0);
          expect(run.getUTCMilliseconds()).toBe(0);
          expect(matchesCronDate(parsed.value, run, "utc")).toBe(true);
          prevMs = ms;
        }
      }),
      { numRuns: 100 },
    );
  });

  test("getNextRuns does not skip any earlier matching minute for daily/hourly schedules", () => {
    const denseCronArb = fc
      .tuple(fieldExprArb(0, 59), fieldExprArb(0, 23))
      .map(([m, h]) => `${m} ${h} * * *`);

    fc.assert(
      fc.property(denseCronArb, referenceDateArb, (expr, fromDate) => {
        const parsed = parseCron(expr);
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;

        const { runs } = getNextRuns(parsed.value, {
          count: 2,
          fromDate,
          timezone: "utc",
        });
        expect(runs.length).toBe(2);
        const first = runs[0];
        if (!first) return;

        // Check every minute strictly between fromDate and first run
        const startMin = (Math.floor(fromDate.getTime() / 60_000) + 1) * 60_000;
        for (let ms = startMin; ms < first.getTime(); ms += 60_000) {
          expect(matchesCronDate(parsed.value, new Date(ms), "utc")).toBe(false);
        }
      }),
      { numRuns: 60 },
    );
  });

  test("Sunday 0, 7, and SUN produce identical parsed values and schedules", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 59 }),
        fc.integer({ min: 0, max: 23 }),
        referenceDateArb,
        (minute, hour, fromDate) => {
          const p0 = parseCron(`${minute} ${hour} * * 0`);
          const p7 = parseCron(`${minute} ${hour} * * 7`);
          const pSun = parseCron(`${minute} ${hour} * * SUN`);

          expect(p0.ok && p7.ok && pSun.ok).toBe(true);
          if (!p0.ok || !p7.ok || !pSun.ok) return;

          expect(p0.value.fields.dayOfWeek.values).toEqual(p7.value.fields.dayOfWeek.values);
          expect(p0.value.fields.dayOfWeek.values).toEqual(pSun.value.fields.dayOfWeek.values);

          const r0 = getNextRuns(p0.value, { count: 3, fromDate, timezone: "utc" }).runs.map((d) =>
            d.getTime(),
          );
          const r7 = getNextRuns(p7.value, { count: 3, fromDate, timezone: "utc" }).runs.map((d) =>
            d.getTime(),
          );
          const rSun = getNextRuns(pSun.value, { count: 3, fromDate, timezone: "utc" }).runs.map(
            (d) => d.getTime(),
          );

          expect(r0).toEqual(r7);
          expect(r0).toEqual(rSun);
        },
      ),
      { numRuns: 50 },
    );
  });
});
