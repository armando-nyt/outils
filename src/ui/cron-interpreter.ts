import type { Readable } from "chico";
import { computed, dom, html, signal, Text, When } from "chico";
import {
  type CronTimezone,
  describeCron,
  getNextRuns,
  type ParsedCron,
  parseCron,
} from "../cron/index.js";
import { copyToClipboard } from "./clipboard.js";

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

export function CronInterpreter(): HTMLElement {
  const expressionInput = signal(DEFAULT_EXPRESSION);
  const timezone = signal<CronTimezone>("local");
  const copiedKey = signal<string | null>(null);
  const copyError = signal("");
  const copyAnnouncement = signal("");
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  let copyRequestId = 0;

  function clearCopyState(): void {
    copyRequestId += 1;
    if (copyTimer !== null) {
      clearTimeout(copyTimer);
      copyTimer = null;
    }
    copiedKey.set(null);
    copyError.set("");
    copyAnnouncement.set("");
  }

  async function handleCopy(key: string, label: string, value: string | null): Promise<void> {
    if (value === null || value.length === 0) return;

    const requestId = ++copyRequestId;
    if (copyTimer !== null) {
      clearTimeout(copyTimer);
      copyTimer = null;
    }

    const result = await copyToClipboard(value);
    if (requestId !== copyRequestId) return;

    if (result.ok) {
      copyError.set("");
      copiedKey.set(key);
      copyAnnouncement.set(`Copied ${label}`);
      copyTimer = setTimeout(() => {
        if (requestId !== copyRequestId) return;
        copiedKey.set(null);
        copyAnnouncement.set("");
        copyTimer = null;
      }, 1800);
    } else {
      copiedKey.set(null);
      copyError.set(result.reason);
      copyAnnouncement.set(result.reason);
    }
  }

  function createCopyButton(
    key: string,
    label: string,
    buttonLabel: string,
    copyValue: Readable<string | null>,
  ): HTMLButtonElement {
    const isCopied = computed(() => copiedKey.get() === key);
    const isDisabled = computed(() => {
      const value = copyValue.get();
      return value === null || value.length === 0;
    });
    const text = computed(() => (isCopied.get() ? "Copied" : buttonLabel));
    const className = computed(() => (isCopied.get() ? "copy-btn is-copied" : "copy-btn"));

    return html.button(
      {
        type: "button",
        className,
        disabled: isDisabled,
        "aria-label": `Copy ${label}`,
        onclick: () => {
          void handleCopy(key, label, copyValue.get());
        },
      },
      Text(text),
    );
  }

  const parsed = computed(() => parseCron(expressionInput.get()));

  const parseError = computed(() => {
    const result = parsed.get();
    return result.ok ? "" : result.error;
  });

  const validCron = computed<ParsedCron | null>(() => {
    const result = parsed.get();
    return result.ok ? result.value : null;
  });

  const hasValidCron = computed(() => validCron.get() !== null);
  const hasCopyError = computed(() => copyError.get().length > 0);

  const trimmedExpression = computed(() => expressionInput.get().trim());

  const description = computed(() => {
    const cron = validCron.get();
    return cron ? describeCron(cron) : "";
  });

  const descriptionCopyValue = computed(() => {
    const text = description.get();
    return text.length > 0 ? text : null;
  });

  const expressionCopyValue = computed(() => {
    const cron = validCron.get();
    return cron ? cron.expression : null;
  });

  const expandedNote = computed(() => {
    const cron = validCron.get();
    return cron?.nickname ? `Expanded: ${cron.expandedExpression}` : "";
  });

  const hasExpandedNote = computed(() => expandedNote.get().length > 0);

  const dayRestrictionNote = computed(() => validCron.get()?.dayRestrictionNote ?? "");
  const hasDayRestrictionNote = computed(() => dayRestrictionNote.get().length > 0);

  const nextRuns = computed(() => {
    const cron = validCron.get();
    if (!cron) return null;
    return getNextRuns(cron, {
      count: NEXT_RUNS_COUNT,
      fromDate: new Date(),
      timezone: timezone.get(),
    });
  });

  const runsCopyValue = computed(() => {
    const result = nextRuns.get();
    if (!result || result.runs.length === 0) return null;
    const tz = timezone.get();
    return result.runs.map((date) => formatRunTimestamp(date, tz)).join("\n");
  });

  const expressionField = html.input({
    id: "cron-expression-input",
    type: "text",
    className: computed(() =>
      parseError.get() ? "text-input cron-input is-invalid" : "text-input cron-input",
    ),
    value: expressionInput.get(),
    autocomplete: "off",
    spellcheck: false,
    placeholder: "0 9 * * 1-5",
    "aria-invalid": computed(() => (parseError.get() ? "true" : "false")),
    "aria-describedby": "cron-hint cron-error",
    oninput: (event: Event) => {
      const target = event.currentTarget as HTMLInputElement;
      clearCopyState();
      expressionInput.set(target.value);
    },
  });

  function applyPreset(expression: string): void {
    clearCopyState();
    expressionInput.set(expression);
    expressionField.value = expression;
  }

  function createFieldBreakdown(): HTMLElement {
    const cards = [0, 1, 2, 3, 4].map((index) => {
      const field = computed(() => validCron.get()?.fieldList[index] ?? null);
      const tokenText = computed(() => field.get()?.raw ?? "—");
      const labelText = computed(() => field.get()?.label ?? "");
      const rangeText = computed(() => field.get()?.rangeLabel ?? "");
      const descText = computed(() => field.get()?.description ?? "");
      const fieldName = computed(() => field.get()?.name ?? "");
      const cardClass = computed(() =>
        field.get()?.isWildcard ? "cron-field-card is-wildcard" : "cron-field-card is-restricted",
      );

      return html.div(
        { className: cardClass, "data-cron-field": fieldName },
        html.div(
          { className: "cron-field-top" },
          html.span({ className: "cron-field-name" }, Text(labelText)),
          html.code({ className: "cron-field-token" }, Text(tokenText)),
        ),
        html.p({ className: "cron-field-meaning" }, Text(descText)),
        html.span({ className: "cron-field-range" }, Text(rangeText)),
      );
    });

    return html.section(
      { className: "panel cron-breakdown-panel", "aria-labelledby": "cron-breakdown-heading" },
      html.h2({ id: "cron-breakdown-heading", className: "panel-title" }, "Field breakdown"),
      html.div({ className: "cron-fields-grid" }, cards),
    );
  }

  const runsHost = html.div({ className: "cron-runs-host" });
  let mountedRuns: Node | Node[] | null = null;

  function syncRuns(): void {
    if (mountedRuns) {
      dom.unmount(mountedRuns);
      mountedRuns = null;
    }

    const result = nextRuns.get();
    if (!result) return;

    const tz = timezone.get();

    if (result.runs.length === 0) {
      mountedRuns = dom.mount(
        runsHost,
        html.p(
          { className: "cron-runs-empty", role: "status" },
          result.note ?? "No upcoming runs found.",
        ),
      );
      return;
    }

    const list = html.ol(
      { className: "cron-runs-list" },
      result.runs.map((date, idx) =>
        html.li(
          { className: "cron-run-item" },
          html.span({ className: "cron-run-index" }, String(idx + 1).padStart(2, "0")),
          html.time(
            { className: "cron-run-time", dateTime: date.toISOString() },
            formatRunTimestamp(date, tz),
          ),
        ),
      ),
    );

    const nodes: Node[] = [list];
    if (result.note) {
      nodes.push(html.p({ className: "cron-runs-note", role: "status" }, result.note));
    }

    mountedRuns = dom.mount(runsHost, nodes);
  }

  syncRuns();
  nextRuns.subscribe(syncRuns);

  return html.div(
    { className: "tool-view cron-view" },
    html.div(
      { className: "tool-header" },
      html.h1({ className: "page-title" }, "Cron Job Interpreter"),
      html.p(
        { className: "page-subtitle" },
        "Translate 5-field POSIX cron expressions and @nicknames into plain English and upcoming run times locally in your browser.",
      ),
    ),
    html.div(
      { className: "calculator-main" },
      html.section(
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
            createCopyButton(
              "expression",
              "cron expression",
              "Copy expression",
              expressionCopyValue,
            ),
          ),
          expressionField,
          html.p(
            { id: "cron-hint", className: "field-hint" },
            "Format: minute hour day-of-month month day-of-week, or @yearly, @monthly, @weekly, @daily, @hourly.",
          ),
          html.p({ id: "cron-error", className: "field-error", role: "alert" }, Text(parseError)),
        ),
        html.div(
          { className: "presets-row", role: "group", "aria-label": "Common cron schedules" },
          CRON_PRESETS.map((preset) =>
            html.button(
              {
                type: "button",
                className: computed(() =>
                  trimmedExpression.get().toLowerCase() === preset.expression.toLowerCase()
                    ? "preset-btn is-active"
                    : "preset-btn",
                ),
                "aria-pressed": computed(() =>
                  trimmedExpression.get().toLowerCase() === preset.expression.toLowerCase()
                    ? "true"
                    : "false",
                ),
                onclick: () => applyPreset(preset.expression),
              },
              preset.label,
            ),
          ),
        ),
      ),
      When(hasValidCron, () =>
        html.div(
          { className: "results-stack" },
          When(hasCopyError, () =>
            html.p({ className: "copy-error-note", role: "alert" }, Text(copyError)),
          ),
          html.section(
            {
              className: "panel cron-summary-panel",
              "aria-labelledby": "cron-summary-heading",
            },
            html.div(
              { className: "panel-header" },
              html.h2(
                { id: "cron-summary-heading", className: "panel-title" },
                "Human-readable schedule",
              ),
              createCopyButton("description", "schedule description", "Copy", descriptionCopyValue),
            ),
            html.p({ className: "cron-description-text" }, Text(description)),
            When(hasExpandedNote, () =>
              html.p({ className: "cron-expanded-note" }, html.code({}, Text(expandedNote))),
            ),
            When(hasDayRestrictionNote, () =>
              html.p({ className: "semantics-note", role: "status" }, Text(dayRestrictionNote)),
            ),
          ),
          createFieldBreakdown(),
          html.section(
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
                  {
                    className: "cron-tz-toggle",
                    role: "group",
                    "aria-label": "Schedule timezone",
                  },
                  html.button(
                    {
                      type: "button",
                      className: computed(() =>
                        timezone.get() === "local" ? "tool-btn is-active" : "tool-btn",
                      ),
                      "aria-pressed": computed(() =>
                        timezone.get() === "local" ? "true" : "false",
                      ),
                      onclick: () => timezone.set("local"),
                    },
                    "Local",
                  ),
                  html.button(
                    {
                      type: "button",
                      className: computed(() =>
                        timezone.get() === "utc" ? "tool-btn is-active" : "tool-btn",
                      ),
                      "aria-pressed": computed(() => (timezone.get() === "utc" ? "true" : "false")),
                      onclick: () => timezone.set("utc"),
                    },
                    "UTC",
                  ),
                ),
                createCopyButton("runs", "scheduled runs", "Copy runs", runsCopyValue),
              ),
            ),
            runsHost,
          ),
        ),
      ),
      html.div(
        { className: "sr-only", role: "status", "aria-live": "polite" },
        Text(copyAnnouncement),
      ),
    ),
  );
}
