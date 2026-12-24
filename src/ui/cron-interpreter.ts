import { html, list, onCleanup, replace } from "chico";
import {
  type CronTimezone,
  describeCron,
  getNextRuns,
  type ParsedCron,
  type ParsedCronField,
  parseCron,
} from "../cron/index.js";
import { createCopier } from "./copy.js";
import { Reference } from "./reference.js";
import { fitToText, setText, setValue, type View } from "./view.js";

const DEFAULT_EXPRESSION = "0 9 * * 1-5";
const NEXT_RUNS_COUNT = 10;
const FIELDS = fieldsOf("* * * * *");

const SYNTAX = [
  { term: "*", meaning: "any value" },
  { term: "1,15", meaning: "a list" },
  { term: "1-5", meaning: "a range" },
  { term: "*/10", meaning: "every 10th" },
];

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

function fieldsOf(expression: string): readonly ParsedCronField[] {
  const parsed = parseCron(expression);
  return parsed.ok ? parsed.value.fieldList : [];
}

/** Writes a nickname such as "@weekly" out as its five fields. */
function expand(expression: string): string {
  return fieldsOf(expression)
    .map((field) => field.raw)
    .join(" ");
}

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
  let draft: { index: number; text: string } | null = null;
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

  function setExpression(next: string, nextDraft: typeof draft = null): void {
    copier.clear();
    draft = nextDraft;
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

  /** The text of each field, including one that is half typed. */
  function fieldTexts(): string[] {
    const texts = parsed.ok
      ? parsed.value.fieldList.map((field) => field.raw)
      : expression.trim().split(/\s+/);
    if (draft) texts[draft.index] = draft.text;
    return texts;
  }

  // An emptied field counts as "*", but stays empty on screen until focus leaves it.
  function setField(index: number, text: string): void {
    const texts = fieldTexts();
    draft = { index, text };
    texts[index] = text;
    setExpression(FIELDS.map((_, i) => texts[i]?.trim() || "*").join(" "), draft);
  }

  function FieldEditor(index: number): View & { input: HTMLInputElement } {
    const { name, label, rangeLabel } = FIELDS[index] as ParsedCronField;
    const id = `cron-field-${name}`;
    const input: HTMLInputElement = html.input({
      id,
      type: "text",
      autocomplete: "off",
      autocapitalize: "off",
      spellcheck: false,
      "data-main-field": index === 0 ? "" : undefined,
      "aria-describedby": `${id}-meaning cron-error`,
      onfocus: () => input.select(),
      onblur: () => {
        if (draft?.index !== index) return;
        draft = null;
        // Only this field: focus also leaves while the whole tool is being removed.
        renderField();
      },
      oninput: () => {
        // A space ends the field, as it does in a crontab. On its own it skips the field.
        const isDone = /\s$/.test(input.value);
        const text = input.value.replace(/\s+/g, "");
        if (text || !isDone) setField(index, text);
        else render();
        if (isDone) editors[index + 1]?.input.focus();
      },
      onpaste: (event) => {
        const pasted = event.clipboardData?.getData("text").trim() ?? "";
        if (!/\s|^@/.test(pasted)) return;
        event.preventDefault();
        setExpression(pasted);
        input.select();
      },
    });
    const meaning = html.p({ id: `${id}-meaning`, className: "cron-field-meaning" });
    const node = html.div(
      { "data-cron-field": name },
      html.label({ htmlFor: id, className: "field-label" }, label),
      input,
      meaning,
      html.span({ className: "cron-field-range" }, rangeLabel),
    );

    function renderField(): void {
      const field = validCron()?.fieldList[index];
      const isInvalid = !parsed.ok && parsed.field === name;
      const text = fieldTexts()[index] ?? "";
      setValue(input, text);
      fitToText(input);
      input.className = isInvalid ? "hero-input is-invalid" : "hero-input";
      input.setAttribute("aria-invalid", String(isInvalid));
      const isWildcard = field ? field.isWildcard : text === "*";
      node.className = `cron-field-card hero-part ${isWildcard ? "is-wildcard" : "is-restricted"}`;
      setText(meaning, field?.description ?? "");
    }

    return { node, input, render: renderField };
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
    const description = html.p({ className: "headline cron-description-text" });
    const header = html.div(
      { className: "panel-header" },
      html.h2({ id: "cron-summary-heading", className: "sr-only" }, "Human-readable schedule"),
      description,
      copyButton.node,
    );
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
    const runs = RunsPanel();
    const node = html.div({ className: "results-stack" });
    let copyErrorNote: HTMLElement | null = null;

    return {
      node,
      render() {
        summary.render();
        runs.render();
        copyErrorNote = copier.error
          ? (copyErrorNote ?? html.p({ className: "copy-error-note", role: "alert" }))
          : null;
        if (copyErrorNote) setText(copyErrorNote, copier.error);
        replace(node, copyErrorNote, summary.node, runs.node);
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
  const editors: ReturnType<typeof FieldEditor>[] = FIELDS.map((_, index) => FieldEditor(index));
  const inputPanel = html.section(
    { className: "hero input-panel", "aria-labelledby": "cron-input-heading" },
    html.h2({ id: "cron-input-heading", className: "sr-only" }, "Cron expression input"),
    html.div(
      { className: "hero-line cron-fields" },
      editors.map((editor) => editor.node),
    ),
    html.div(
      { className: "cron-expression-row" },
      html.label(
        { htmlFor: "cron-expression-input", className: "field-label" },
        "Whole expression",
      ),
      expressionField,
      copyExpression.node,
    ),
    error,
    html.p(
      { id: "cron-hint", className: "field-hint" },
      "Paste an expression into any field. Also accepts @yearly, @monthly, @weekly, @daily and @hourly.",
    ),
  );
  const reference = html.div(
    { className: "reference-stack" },
    Reference({ title: "Syntax", rows: SYNTAX }),
    Reference({
      title: "Start from",
      label: "Common cron schedules",
      rows: presets.map(({ node, expression }) => ({
        term: node,
        meaning: html.code(expand(expression)),
      })),
    }),
  );
  const main = html.div({ className: "tool-main has-reference" });
  const liveStatus = html.div({ className: "sr-only", role: "status", "aria-live": "polite" });
  let results: View | null = null;

  function render(): void {
    setValue(expressionField, expression);
    expressionField.className = `text-input cron-input${parsed.ok ? "" : " is-invalid"}`;
    expressionField.setAttribute("aria-invalid", String(!parsed.ok));
    setText(error, parsed.ok ? "" : parsed.error);
    copyExpression.render();
    for (const editor of editors) editor.render();

    const current = expression.trim().toLowerCase();
    for (const preset of presets) {
      const isActive = preset.expression.toLowerCase() === current;
      preset.node.className = isActive ? "preset-btn is-active" : "preset-btn";
      preset.node.setAttribute("aria-pressed", String(isActive));
    }

    results = parsed.ok ? (results ?? Results()) : null;
    results?.render();
    setText(liveStatus, copier.announcement);
    replace(main, inputPanel, results?.node, reference, liveStatus);
  }

  const node = html.div(
    { className: "tool-view cron-view" },
    html.h1({ className: "sr-only" }, "Cron Job Interpreter"),
    main,
  );
  onCleanup(node, copier.clear);

  render();
  return { node, render };
}
