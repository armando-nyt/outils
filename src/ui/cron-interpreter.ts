import { html, list, onCleanup, replace } from "chico";
import {
  type CronTimezone,
  describeCron,
  getNextRuns,
  type ParsedCron,
  parseCron,
} from "../cron/index.js";
import { createCopier } from "./copy.js";
import { setText, setValue, type View } from "./view.js";

const DEFAULT_EXPRESSION = "0 9 * * 1-5";
const NEXT_RUNS_COUNT = 10;

type CronPreset = {
  readonly label: string;
  readonly expression: string;
};

const CRON_PRESETS: readonly CronPreset[] = [
  { label: "Every 5 min", expression: "*/5 * * * *" },
  { label: "Hourly", expression: "0 * * * *" },
  { label: "Daily", expression: "0 0 * * *" },
  { label: "Weekdays 9:00", expression: "0 9 * * 1-5" },
  { label: "Monthly", expression: "0 0 1 * *" },
  { label: "@weekly", expression: "@weekly" },
];

const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function formatUtcOffset(offsetMinutesEast: number): string {
  const sign = offsetMinutesEast >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutesEast);
  const hours = Math.floor(abs / 60);
  const minutes = abs % 60;
  return `UTC${sign}${pad2(hours)}:${pad2(minutes)}`;
}

function formatRunTimestamp(date: Date, timezone: CronTimezone): string {
  const weekday = SHORT_WEEKDAYS[timezone === "utc" ? date.getUTCDay() : date.getDay()] ?? "";
  const year = timezone === "utc" ? date.getUTCFullYear() : date.getFullYear();
  const month = pad2((timezone === "utc" ? date.getUTCMonth() : date.getMonth()) + 1);
  const day = pad2(timezone === "utc" ? date.getUTCDate() : date.getDate());
  const hour = pad2(timezone === "utc" ? date.getUTCHours() : date.getHours());
  const minute = pad2(timezone === "utc" ? date.getUTCMinutes() : date.getMinutes());
  const tzLabel = timezone === "utc" ? "UTC" : formatUtcOffset(-date.getTimezoneOffset());
  return `${weekday}, ${year}-${month}-${day} ${hour}:${minute} ${tzLabel}`;
}

export function CronInterpreter(): View {
  let expression = DEFAULT_EXPRESSION;
  let timezone: CronTimezone = "local";
  let parsed = parseCron(expression);
  let nextRuns = findNextRuns();
  const copier = createCopier(render);

  function validCron(): ParsedCron | null {
    return parsed.ok ? parsed.value : null;
  }

  // Reads the clock, so it runs when the schedule changes and never in render().
  function findNextRuns() {
    if (!parsed.ok) return null;
    return {
      timezone,
      ...getNextRuns(parsed.value, { count: NEXT_RUNS_COUNT, fromDate: new Date(), timezone }),
    };
  }

  function setExpression(next: string): void {
    copier.clear();
    expression = next;
    parsed = parseCron(expression);
    nextRuns = findNextRuns();
    render();
  }

  function setTimezone(next: CronTimezone): void {
    timezone = next;
    nextRuns = findNextRuns();
    render();
  }

  function FieldCard(index: number): View {
    const name = html.span({ className: "cron-field-name" });
    const token = html.code({ className: "cron-field-token" });
    const meaning = html.p({ className: "cron-field-meaning" });
    const range = html.span({ className: "cron-field-range" });
    const node = html.div(html.div({ className: "cron-field-top" }, name, token), meaning, range);

    return {
      node,
      render() {
        const field = validCron()?.fieldList[index];
        if (!field) return;
        node.className = `cron-field-card ${field.isWildcard ? "is-wildcard" : "is-restricted"}`;
        node.dataset.cronField = field.name;
        setText(name, field.label);
        setText(token, field.raw);
        setText(meaning, field.description);
        setText(range, field.rangeLabel);
      },
    };
  }

  function SummaryPanel(): View {
    const copyButton = copier.Button({
      key: "description",
      label: "schedule description",
      value: () => {
        const cron = validCron();
        return cron && describeCron(cron);
      },
    });
    const header = html.div(
      { className: "panel-header" },
      html.h2({ id: "cron-summary-heading", className: "panel-title" }, "Human-readable schedule"),
      copyButton.node,
    );
    const description = html.p({ className: "cron-description-text" });
    const node = html.section({
      className: "panel cron-summary-panel",
      "aria-labelledby": "cron-summary-heading",
    });
    let dayNote: HTMLElement | null = null;

    return {
      node,
      render() {
        const cron = validCron();
        if (!cron) return;
        copyButton.render();
        setText(description, describeCron(cron));
        dayNote = cron.dayRestrictionNote
          ? (dayNote ?? html.p({ className: "semantics-note", role: "status" }))
          : null;
        if (dayNote) setText(dayNote, cron.dayRestrictionNote ?? "");
        replace(
          node,
          header,
          description,
          cron.nickname
            ? html.p(
                { className: "cron-expanded-note" },
                html.code(`Expanded: ${cron.expandedExpression}`),
              )
            : null,
          dayNote,
        );
      },
    };
  }

  function RunsList(result: NonNullable<typeof nextRuns>): { node: HTMLElement } {
    if (result.runs.length === 0) {
      return {
        node: html.div(
          { className: "cron-runs-host" },
          html.p(
            { className: "cron-runs-empty", role: "status" },
            result.note ?? "No upcoming runs found.",
          ),
        ),
      };
    }
    return {
      node: html.div(
        { className: "cron-runs-host" },
        html.ol(
          { className: "cron-runs-list" },
          result.runs.map((date, index) =>
            html.li(
              { className: "cron-run-item" },
              html.span({ className: "cron-run-index" }, pad2(index + 1)),
              html.time(
                { className: "cron-run-time", dateTime: date.toISOString() },
                formatRunTimestamp(date, result.timezone),
              ),
            ),
          ),
        ),
        result.note ? html.p({ className: "cron-runs-note", role: "status" }, result.note) : null,
      ),
    };
  }

  function RunsPanel(): View {
    const zones = (["local", "utc"] as const).map((zone) => ({
      zone,
      node: html.button(
        { type: "button", onclick: () => setTimezone(zone) },
        zone === "utc" ? "UTC" : "Local",
      ),
    }));
    const copyButton = copier.Button({
      key: "runs",
      label: "scheduled runs",
      text: "Copy runs",
      value: () =>
        nextRuns?.runs.map((date) => formatRunTimestamp(date, timezone)).join("\n") ?? null,
    });
    const runs = html.div();

    return {
      node: html.section(
        { className: "panel cron-runs-panel", "aria-labelledby": "cron-runs-heading" },
        html.div(
          { className: "panel-header" },
          html.h2(
            { id: "cron-runs-heading", className: "panel-title" },
            `Next ${NEXT_RUNS_COUNT} scheduled runs`,
          ),
          html.div(
            { className: "cron-runs-controls" },
            html.div(
              { className: "cron-tz-toggle", role: "group", "aria-label": "Schedule timezone" },
              zones.map((zone) => zone.node),
            ),
            copyButton.node,
          ),
        ),
        runs,
      ),
      render() {
        for (const { zone, node } of zones) {
          const isActive = zone === timezone;
          node.className = isActive ? "tool-btn is-active" : "tool-btn";
          node.setAttribute("aria-pressed", String(isActive));
        }
        copyButton.render();
        // Each search makes a new result object, so a new schedule rebuilds the runs.
        list(runs, nextRuns ? [nextRuns] : [], {
          key: (result) => result,
          create: RunsList,
          update: () => {},
        });
      },
    };
  }

  function Results(): View {
    const summary = SummaryPanel();
    const cards = [0, 1, 2, 3, 4].map(FieldCard);
    const breakdown = html.section(
      { className: "panel cron-breakdown-panel", "aria-labelledby": "cron-breakdown-heading" },
      html.h2({ id: "cron-breakdown-heading", className: "panel-title" }, "Field breakdown"),
      html.div(
        { className: "cron-fields-grid" },
        cards.map((card) => card.node),
      ),
    );
    const runs = RunsPanel();
    const node = html.div({ className: "results-stack" });
    let copyErrorNote: HTMLElement | null = null;

    return {
      node,
      render() {
        summary.render();
        for (const card of cards) card.render();
        runs.render();
        copyErrorNote = copier.error
          ? (copyErrorNote ?? html.p({ className: "copy-error-note", role: "alert" }))
          : null;
        if (copyErrorNote) setText(copyErrorNote, copier.error);
        replace(node, copyErrorNote, summary.node, breakdown, runs.node);
      },
    };
  }

  const copyExpression = copier.Button({
    key: "expression",
    label: "cron expression",
    text: "Copy expression",
    value: () => validCron()?.expression ?? null,
  });
  const expressionField = html.input({
    id: "cron-expression-input",
    type: "text",
    autocomplete: "off",
    spellcheck: false,
    placeholder: "0 9 * * 1-5",
    "aria-describedby": "cron-hint cron-error",
    oninput: () => setExpression(expressionField.value),
  });
  const error = html.p({ id: "cron-error", className: "field-error", role: "alert" });
  const presets = CRON_PRESETS.map((preset) => ({
    expression: preset.expression,
    node: html.button(
      { type: "button", onclick: () => setExpression(preset.expression) },
      preset.label,
    ),
  }));
  const inputPanel = html.section(
    { className: "panel input-panel", "aria-labelledby": "cron-input-heading" },
    html.h2({ id: "cron-input-heading", className: "sr-only" }, "Cron expression input"),
    html.div(
      { className: "field-group" },
      html.div(
        { className: "cron-label-row" },
        html.label(
          { htmlFor: "cron-expression-input", className: "field-label" },
          "Cron expression",
        ),
        copyExpression.node,
      ),
      expressionField,
      html.p(
        { id: "cron-hint", className: "field-hint" },
        "Format: minute hour day-of-month month day-of-week, or @yearly, @monthly, @weekly, @daily, @hourly.",
      ),
      error,
    ),
    html.div(
      { className: "presets-row", role: "group", "aria-label": "Common cron schedules" },
      presets.map((preset) => preset.node),
    ),
  );
  const main = html.div({ className: "calculator-main" });
  const liveStatus = html.div({ className: "sr-only", role: "status", "aria-live": "polite" });
  let results: View | null = null;

  function render(): void {
    setValue(expressionField, expression);
    expressionField.className = `text-input cron-input${parsed.ok ? "" : " is-invalid"}`;
    expressionField.setAttribute("aria-invalid", String(!parsed.ok));
    setText(error, parsed.ok ? "" : parsed.error);
    copyExpression.render();

    const current = expression.trim().toLowerCase();
    for (const preset of presets) {
      const isActive = preset.expression.toLowerCase() === current;
      preset.node.className = isActive ? "preset-btn is-active" : "preset-btn";
      preset.node.setAttribute("aria-pressed", String(isActive));
    }

    results = parsed.ok ? (results ?? Results()) : null;
    results?.render();
    setText(liveStatus, copier.announcement);
    replace(main, inputPanel, results?.node, liveStatus);
  }

  const node = html.div(
    { className: "tool-view cron-view" },
    html.div(
      { className: "tool-header" },
      html.h1({ className: "page-title" }, "Cron Job Interpreter"),
      html.p(
        { className: "page-subtitle" },
        "Translate 5-field POSIX cron expressions and @nicknames into plain English and upcoming run times locally in your browser.",
      ),
    ),
    main,
  );
  onCleanup(node, copier.clear);

  render();
  return { node, render };
}
