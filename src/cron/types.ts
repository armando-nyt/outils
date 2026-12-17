export type CronFieldName = "minute" | "hour" | "dayOfMonth" | "month" | "dayOfWeek";

export type CronNickname =
  "@yearly" | "@annually" | "@monthly" | "@weekly" | "@daily" | "@midnight" | "@hourly";

export type CronTimezone = "local" | "utc";

export type CronFieldSpec = {
  readonly name: CronFieldName;
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly inputMax: number;
  readonly rangeLabel: string;
};

export type ParsedCronField = {
  readonly name: CronFieldName;
  readonly label: string;
  readonly raw: string;
  readonly rangeLabel: string;
  readonly min: number;
  readonly max: number;
  readonly isWildcard: boolean;
  readonly values: readonly number[];
  readonly description: string;
};

export type ParsedCron = {
  readonly expression: string;
  readonly nickname: CronNickname | null;
  readonly expandedExpression: string;
  readonly fields: {
    readonly minute: ParsedCronField;
    readonly hour: ParsedCronField;
    readonly dayOfMonth: ParsedCronField;
    readonly month: ParsedCronField;
    readonly dayOfWeek: ParsedCronField;
  };
  readonly fieldList: readonly [
    ParsedCronField,
    ParsedCronField,
    ParsedCronField,
    ParsedCronField,
    ParsedCronField,
  ];
  readonly bothDayFieldsRestricted: boolean;
  readonly dayRestrictionNote: string | null;
};

export type CronParseResult =
  | { readonly ok: true; readonly value: ParsedCron }
  | { readonly ok: false; readonly error: string; readonly field?: CronFieldName };

export type NextRunsOptions = {
  readonly count?: number;
  readonly fromDate?: Date;
  readonly timezone?: CronTimezone;
};

export type NextRunsResult = {
  readonly runs: readonly Date[];
  readonly exhausted: boolean;
  readonly note: string | null;
};

export type CronInterpretation = {
  readonly parsed: ParsedCron;
  readonly description: string;
  readonly nextRuns: NextRunsResult;
};

export type CronInterpretResult =
  | { readonly ok: true; readonly value: CronInterpretation }
  | { readonly ok: false; readonly error: string; readonly field?: CronFieldName };
