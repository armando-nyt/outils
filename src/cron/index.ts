import { describeCron } from "./describe.js";
import { CRON_NICKNAMES, parseCron } from "./parse.js";
import { getNextRuns, matchesCronDate } from "./schedule.js";
import type { CronInterpretResult, NextRunsOptions } from "./types.js";

export type {
  CronFieldName,
  CronInterpretation,
  CronInterpretResult,
  CronNickname,
  CronParseResult,
  CronTimezone,
  NextRunsOptions,
  NextRunsResult,
  ParsedCron,
  ParsedCronField,
} from "./types.js";

export { CRON_NICKNAMES, describeCron, getNextRuns, matchesCronDate, parseCron };

export function interpretCron(
  expression: string,
  options: NextRunsOptions = {},
): CronInterpretResult {
  const parsed = parseCron(expression);
  if (!parsed.ok) {
    return parsed;
  }

  return {
    ok: true,
    value: {
      parsed: parsed.value,
      description: describeCron(parsed.value),
      nextRuns: getNextRuns(parsed.value, options),
    },
  };
}
