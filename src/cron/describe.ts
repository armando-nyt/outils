import type { CronFieldName, ParsedCron, ParsedCronField } from "./types.js";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

const DAY_OF_WEEK_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatHour(hour: number): string {
  return `${pad2(hour)}:00`;
}

function monthName(month: number): string {
  return MONTH_NAMES[month - 1] ?? String(month);
}

function dayOfWeekName(day: number): string {
  return DAY_OF_WEEK_NAMES[day] ?? String(day);
}

function joinList(items: readonly string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

function isContiguous(values: readonly number[]): boolean {
  if (values.length < 2) return false;
  for (let i = 1; i < values.length; i++) {
    const prev = values[i - 1];
    const curr = values[i];
    if (prev === undefined || curr === undefined || curr !== prev + 1) {
      return false;
    }
  }
  return true;
}

type SimpleStepPattern =
  | { kind: "wildcard-step"; step: number }
  | { kind: "range-step"; start: number; end: number; step: number }
  | { kind: "start-step"; start: number; step: number }
  | null;

function detectSimpleStep(raw: string, values: readonly number[], min: number): SimpleStepPattern {
  if (raw.includes(",") || !raw.includes("/")) return null;
  const parts = raw.split("/");
  if (parts.length !== 2) return null;
  const base = parts[0] ?? "";
  const step = Number(parts[1]);
  if (!Number.isInteger(step) || step <= 0) return null;

  if (base === "*") {
    return { kind: "wildcard-step", step };
  }

  const first = values[0];
  const last = values[values.length - 1];
  if (first === undefined || last === undefined) return null;

  if (base.includes("-")) {
    return { kind: "range-step", start: first, end: last, step };
  }

  if (first >= min) {
    return { kind: "start-step", start: first, step };
  }

  return null;
}

function formatUnit(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : `${count} ${plural}`;
}

export function describeField(
  name: CronFieldName,
  raw: string,
  isWildcard: boolean,
  values: readonly number[],
): string {
  if (name === "minute") {
    if (isWildcard) return "Every minute";
    const stepPattern = detectSimpleStep(raw, values, 0);
    if (stepPattern?.kind === "wildcard-step") {
      return stepPattern.step === 1 ? "Every minute" : `Every ${stepPattern.step} minutes`;
    }
    if (stepPattern?.kind === "range-step") {
      return `Every ${formatUnit(stepPattern.step, "minute", "minutes")} from ${stepPattern.start} through ${stepPattern.end}`;
    }
    if (stepPattern?.kind === "start-step") {
      return `Every ${formatUnit(stepPattern.step, "minute", "minutes")} starting at minute ${stepPattern.start}`;
    }
    if (values.length === 1 && values[0] !== undefined) {
      return `At minute ${values[0]}`;
    }
    if (values.length >= 3 && isContiguous(values)) {
      return `Minutes ${values[0]} through ${values[values.length - 1]}`;
    }
    return `Minutes ${joinList(values.map(String))}`;
  }

  if (name === "hour") {
    if (isWildcard) return "Every hour";
    const stepPattern = detectSimpleStep(raw, values, 0);
    if (stepPattern?.kind === "wildcard-step") {
      return stepPattern.step === 1 ? "Every hour" : `Every ${stepPattern.step} hours`;
    }
    if (stepPattern?.kind === "range-step") {
      return `Every ${formatUnit(stepPattern.step, "hour", "hours")} from ${formatHour(stepPattern.start)} through ${formatHour(stepPattern.end)}`;
    }
    if (stepPattern?.kind === "start-step") {
      return `Every ${formatUnit(stepPattern.step, "hour", "hours")} starting at ${formatHour(stepPattern.start)}`;
    }
    if (values.length === 1 && values[0] !== undefined) {
      return `At ${formatHour(values[0])}`;
    }
    if (values.length >= 3 && isContiguous(values)) {
      const first = values[0] ?? 0;
      const last = values[values.length - 1] ?? 0;
      return `Hours ${formatHour(first)} through ${formatHour(last)}`;
    }
    return `Hours ${joinList(values.map(formatHour))}`;
  }

  if (name === "dayOfMonth") {
    if (isWildcard) return "Every day of the month";
    const stepPattern = detectSimpleStep(raw, values, 1);
    if (stepPattern?.kind === "wildcard-step") {
      return stepPattern.step === 1 ? "Every day of the month" : `Every ${stepPattern.step} days`;
    }
    if (stepPattern?.kind === "range-step") {
      return `Every ${formatUnit(stepPattern.step, "day", "days")} from day ${stepPattern.start} through ${stepPattern.end}`;
    }
    if (stepPattern?.kind === "start-step") {
      return `Every ${formatUnit(stepPattern.step, "day", "days")} starting on day ${stepPattern.start}`;
    }
    if (values.length === 1 && values[0] !== undefined) {
      return `On day ${values[0]}`;
    }
    if (values.length >= 3 && isContiguous(values)) {
      return `Days ${values[0]} through ${values[values.length - 1]}`;
    }
    return `Days ${joinList(values.map(String))}`;
  }

  if (name === "month") {
    if (isWildcard) return "Every month";
    const stepPattern = detectSimpleStep(raw, values, 1);
    if (stepPattern?.kind === "wildcard-step") {
      return stepPattern.step === 1 ? "Every month" : `Every ${stepPattern.step} months`;
    }
    if (stepPattern?.kind === "range-step") {
      return `Every ${formatUnit(stepPattern.step, "month", "months")} from ${monthName(stepPattern.start)} through ${monthName(stepPattern.end)}`;
    }
    if (stepPattern?.kind === "start-step") {
      return `Every ${formatUnit(stepPattern.step, "month", "months")} starting in ${monthName(stepPattern.start)}`;
    }
    if (values.length === 1 && values[0] !== undefined) {
      return `In ${monthName(values[0])}`;
    }
    if (values.length >= 3 && isContiguous(values)) {
      const first = values[0] ?? 1;
      const last = values[values.length - 1] ?? 1;
      return `${monthName(first)} through ${monthName(last)}`;
    }
    return joinList(values.map(monthName));
  }

  // dayOfWeek
  if (isWildcard) return "Every day of the week";
  const stepPattern = detectSimpleStep(raw, values, 0);
  if (stepPattern?.kind === "wildcard-step") {
    return stepPattern.step === 1
      ? "Every day of the week"
      : `Every ${stepPattern.step} days of the week`;
  }
  if (values.length === 1 && values[0] !== undefined) {
    return `On ${dayOfWeekName(values[0])}`;
  }
  if (values.length >= 3 && isContiguous(values)) {
    const first = values[0] ?? 0;
    const last = values[values.length - 1] ?? 0;
    return `${dayOfWeekName(first)} through ${dayOfWeekName(last)}`;
  }
  return joinList(values.map(dayOfWeekName));
}

function lowercaseFirst(text: string): string {
  if (text.length === 0) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function describeDomClause(field: ParsedCronField): string {
  const stepPattern = detectSimpleStep(field.raw, field.values, 1);
  if (stepPattern?.kind === "wildcard-step") {
    return stepPattern.step === 1
      ? "every day of the month"
      : `every ${stepPattern.step} days of the month`;
  }
  if (stepPattern?.kind === "range-step") {
    return `every ${formatUnit(stepPattern.step, "day", "days")} from day ${stepPattern.start} through ${stepPattern.end} of the month`;
  }
  if (stepPattern?.kind === "start-step") {
    return `every ${formatUnit(stepPattern.step, "day", "days")} of the month starting on day ${stepPattern.start}`;
  }
  if (field.values.length === 1 && field.values[0] !== undefined) {
    return `on day ${field.values[0]} of the month`;
  }
  if (field.values.length >= 3 && isContiguous(field.values)) {
    return `on days ${field.values[0]} through ${field.values[field.values.length - 1]} of the month`;
  }
  return `on days ${joinList(field.values.map(String))} of the month`;
}

function describeDowClause(field: ParsedCronField): string {
  const stepPattern = detectSimpleStep(field.raw, field.values, 0);
  if (stepPattern?.kind === "wildcard-step") {
    return stepPattern.step === 1
      ? "every day of the week"
      : `every ${stepPattern.step} days of the week`;
  }
  if (field.values.length === 1 && field.values[0] !== undefined) {
    return `on ${dayOfWeekName(field.values[0])}`;
  }
  if (field.values.length >= 3 && isContiguous(field.values)) {
    const first = field.values[0] ?? 0;
    const last = field.values[field.values.length - 1] ?? 0;
    return `${dayOfWeekName(first)} through ${dayOfWeekName(last)}`;
  }
  return `on ${joinList(field.values.map(dayOfWeekName))}`;
}

function describeMonthClause(field: ParsedCronField): string {
  const stepPattern = detectSimpleStep(field.raw, field.values, 1);
  if (stepPattern?.kind === "wildcard-step") {
    return stepPattern.step === 1 ? "every month" : `every ${stepPattern.step} months`;
  }
  if (stepPattern?.kind === "range-step") {
    return `every ${formatUnit(stepPattern.step, "month", "months")} from ${monthName(stepPattern.start)} through ${monthName(stepPattern.end)}`;
  }
  if (stepPattern?.kind === "start-step") {
    return `every ${formatUnit(stepPattern.step, "month", "months")} starting in ${monthName(stepPattern.start)}`;
  }
  if (field.values.length === 1 && field.values[0] !== undefined) {
    return `in ${monthName(field.values[0])}`;
  }
  if (field.values.length >= 3 && isContiguous(field.values)) {
    const first = field.values[0] ?? 1;
    const last = field.values[field.values.length - 1] ?? 1;
    return `${monthName(first)} through ${monthName(last)}`;
  }
  return `in ${joinList(field.values.map(monthName))}`;
}

function describeTimeClause(minute: ParsedCronField, hour: ParsedCronField): string {
  const allMinutes = minute.values.length === 60;
  const allHours = hour.values.length === 24;

  if (minute.values.length === 1 && hour.values.length === 1) {
    const h = hour.values[0] ?? 0;
    const m = minute.values[0] ?? 0;
    return `At ${pad2(h)}:${pad2(m)}`;
  }

  if (allMinutes && allHours) {
    return "Every minute";
  }

  if (minute.values.length === 1 && allHours) {
    const m = minute.values[0] ?? 0;
    return `Every hour, at minute ${m}`;
  }

  if (allMinutes && !allHours) {
    if (hour.values.length === 1 && hour.values[0] !== undefined) {
      return `Every minute during hour ${formatHour(hour.values[0])}`;
    }
    return `Every minute, ${lowercaseFirst(hour.description)}`;
  }

  if (allHours) {
    const minDesc = minute.description;
    if (minDesc.startsWith("Minutes ")) {
      return `At ${lowercaseFirst(minDesc)} of every hour`;
    }
    return minDesc;
  }

  if (minute.values.length === 1 && minute.values[0] !== undefined) {
    return `At minute ${minute.values[0]}, ${lowercaseFirst(hour.description)}`;
  }

  const minPrefix = minute.description.startsWith("Minutes ")
    ? `At ${lowercaseFirst(minute.description)}`
    : minute.description;

  if (hour.values.length === 1 && hour.values[0] !== undefined) {
    return `${minPrefix} during hour ${formatHour(hour.values[0])}`;
  }

  return `${minPrefix}, ${lowercaseFirst(hour.description)}`;
}

export function describeCron(parsed: ParsedCron): string {
  const { minute, hour, dayOfMonth, month, dayOfWeek } = parsed.fields;
  const clauses: string[] = [describeTimeClause(minute, hour)];

  const domRestricted = !dayOfMonth.isWildcard;
  const dowRestricted = !dayOfWeek.isWildcard;
  const monthRestricted = !month.isWildcard;

  if (domRestricted && dowRestricted) {
    clauses.push(`${describeDomClause(dayOfMonth)}, or ${describeDowClause(dayOfWeek)}`);
  } else if (domRestricted) {
    clauses.push(describeDomClause(dayOfMonth));
  } else if (dowRestricted) {
    clauses.push(describeDowClause(dayOfWeek));
  } else if (hour.values.length < 24 && !monthRestricted) {
    clauses.push("every day");
  }

  if (monthRestricted) {
    clauses.push(describeMonthClause(month));
  }

  return clauses.join(", ");
}
