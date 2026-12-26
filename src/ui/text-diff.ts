import { html, list, onCleanup } from "chico";
import {
  compareText,
  type DiffSection,
  foldRows,
  formatPatch,
  isTooLarge,
  type TextDiff as TextDiffResult,
} from "../diff/index.js";
import { createCopier } from "./copy.js";
import { type DiffLayout, DiffTable, plural, ROWS_PER_PAGE } from "./diff-table.js";
import { setText, setValue, type View } from "./view.js";

const CONTEXT_LINES = 3;
/** Shorter unchanged stretches are shown: a button would take as much room. */
const MIN_FOLD = 4;

const SAMPLE = {
  before: `service: outils
port: 8080
retries: 3
timeout: 30s
log_level: info
region: us-east-1
cache: true
tls:
  enabled: false
  min_version: "1.2"
owner: platform
`,
  after: `service: outils
port: 8080
retries: 5
timeout: 30s
log_level: info
region: us-east-1
cache: true
tls:
  enabled: true
  min_version: "1.3"
  redirect_http: true
owner: platform
`,
};

type Side = "before" | "after";

function describe({ added, removed }: TextDiffResult): string {
  if (added && removed) {
    return `${added.toLocaleString()} ${plural(added)} added, ${removed.toLocaleString()} removed`;
  }
  if (added) return `${added.toLocaleString()} ${plural(added)} added`;
  if (removed) return `${removed.toLocaleString()} ${plural(removed)} removed`;
  return "No differences";
}

function foldLongStretches(diff: TextDiffResult): DiffSection[] {
  return foldRows(diff.rows, CONTEXT_LINES).map((section) =>
    section.folded && section.rows.length < MIN_FOLD ? { ...section, folded: false } : section,
  );
}

export function TextDiff(): View {
  const texts = { before: "", after: "" };
  const ignore = { whitespace: false, case: false };
  const narrow = window.matchMedia?.("(max-width: 820px)");
  let chosenLayout: DiffLayout | null = null;
  let diff: TextDiffResult | null = null;
  let sections: DiffSection[] = [];
  let unfolded = new Set<DiffSection>();
  let limit = ROWS_PER_PAGE;
  /** Replaced whenever the table has to be drawn again. */
  let drawing = {};
  const copier = createCopier(render);

  const isLarge = () => isTooLarge(texts.before) || isTooLarge(texts.after);
  const getLayout = (): DiffLayout => chosenLayout ?? (narrow?.matches ? "unified" : "split");

  function compare(): void {
    copier.clear();
    diff =
      texts.before && texts.after && !isLarge()
        ? compareText(texts.before, texts.after, {
            ignoreWhitespace: ignore.whitespace,
            ignoreCase: ignore.case,
            ignoreFinalNewline: true,
          })
        : null;
    sections = diff ? foldLongStretches(diff) : [];
    unfolded = new Set();
    limit = ROWS_PER_PAGE;
    drawing = {};
    render();
  }

  function setTexts(next: { before: string; after: string }): void {
    Object.assign(texts, next);
    compare();
  }

  function redraw(): void {
    drawing = {};
    render();
  }

  /** For a button in the table, which goes away when the table is drawn again. */
  function redrawKeepingFocus(): void {
    redraw();
    tableHost.querySelector<HTMLElement>(".diff-table")?.focus({ preventScroll: true });
  }

  function describeNotes(): string {
    const notes: string[] = [];
    const ignored = [ignore.whitespace && "whitespace", ignore.case && "case"].filter(Boolean);
    if (ignored.length > 0) {
      notes.push(`Ignoring ${ignored.join(" and ")}. The copied patch still has every difference.`);
    }
    if (texts.before.endsWith("\n") !== texts.after.endsWith("\n")) {
      const side = texts.before.endsWith("\n") ? "Before" : "After";
      notes.push(`Only ${side} ends with a line break.`);
    }
    return notes.join(" ");
  }

  function Field(side: Side, label: string, placeholder: string) {
    const input = html.textarea({
      id: `diff-${side}`,
      className: "text-input diff-textarea",
      "data-main-field": side === "before" ? "" : undefined,
      rows: 9,
      spellcheck: false,
      autocomplete: "off",
      placeholder,
      oninput: (event) => {
        setTexts({ ...texts, [side]: input.value });
        const isPaste = event instanceof InputEvent && event.inputType === "insertFromPaste";
        if (isPaste && side === "before" && !texts.after) after.input.focus();
      },
    });
    const node = html.div(
      { className: `is-${side}` },
      html.label({ htmlFor: input.id, className: "field-label" }, label),
      input,
    );
    return { node, input };
  }

  const before = Field("before", "Before", "Paste the original text…");
  const after = Field("after", "After", "Paste the changed text…");

  function ToolButton(text: string, onclick: () => void): HTMLButtonElement {
    return html.button({ type: "button", className: "tool-btn", onclick }, text);
  }
  function setPressed(button: HTMLButtonElement, isPressed: boolean): void {
    button.className = isPressed ? "tool-btn is-active" : "tool-btn";
    button.setAttribute("aria-pressed", String(isPressed));
  }

  const swapButton = ToolButton("Swap", () =>
    setTexts({ before: texts.after, after: texts.before }),
  );
  const clearButton = ToolButton("Clear", () => setTexts({ before: "", after: "" }));
  const ignoreButtons = (["whitespace", "case"] as const).map((key) => ({
    key,
    node: ToolButton(`Ignore ${key}`, () => {
      ignore[key] = !ignore[key];
      compare();
    }),
  }));
  const layoutButtons = (["split", "unified"] as const).map((layout) => ({
    layout,
    node: ToolButton(layout === "split" ? "Side by side" : "One column", () => {
      chosenLayout = layout;
      redraw();
    }),
  }));
  const copyPatch = copier.Button({
    key: "patch",
    label: "patch",
    text: "Copy patch",
    value: () => formatPatch(texts.before, texts.after),
    isEnabled: () => texts.before !== texts.after,
  });

  const errorNote = html.p({ className: "field-error", role: "alert" });
  const headline = html.p({ className: "headline" });
  const notes = html.p({ className: "field-hint diff-notes" });
  const copyError = html.p({ className: "copy-error-note field-error", role: "alert" });
  const tableHost = html.div();
  // Outside the results, because an element that has just appeared may not be announced.
  const diffStatus = html.div({ className: "sr-only", role: "status" });
  const liveStatus = html.div({ className: "sr-only", role: "status", "aria-live": "polite" });
  const results = html.section(
    { className: "diff-results", "aria-label": "Differences" },
    html.div(
      { className: "diff-summary" },
      headline,
      html.div(
        { className: "button-group" },
        html.div(
          { className: "toggle-group", role: "group", "aria-label": "Layout" },
          layoutButtons.map(({ node }) => node),
        ),
        copyPatch.node,
      ),
    ),
    notes,
    copyError,
    tableHost,
  );

  function render(): void {
    const isLargeNow = isLarge();
    setValue(before.input, texts.before);
    setValue(after.input, texts.after);
    for (const { key, node } of ignoreButtons) setPressed(node, ignore[key]);
    for (const { layout, node } of layoutButtons) setPressed(node, layout === getLayout());
    swapButton.disabled = texts.before === texts.after;
    clearButton.disabled = !texts.before && !texts.after;
    setText(
      errorNote,
      isLargeNow
        ? "Too large to compare here. Each text can have 50,000 lines or 2 million characters."
        : "",
    );

    results.hidden = !diff;
    setText(headline, diff ? describe(diff) : "");
    setText(diffStatus, headline.textContent ?? "");
    setText(notes, diff ? describeNotes() : "");
    setText(copyError, copier.error);
    setText(liveStatus, copier.announcement);
    copyPatch.render();
    list(tableHost, diff && diff.added + diff.removed > 0 ? [drawing] : [], {
      key: (item) => item,
      create: () => ({
        node: DiffTable({
          sections,
          unfolded,
          layout: getLayout(),
          limit,
          onUnfold: (section) => {
            unfolded.add(section);
            redrawKeepingFocus();
          },
          onShowMore: () => {
            limit += ROWS_PER_PAGE;
            redrawKeepingFocus();
          },
        }),
      }),
      update: () => {}, // A change of what to draw comes with a new `drawing`.
    });
  }

  const node = html.div(
    { className: "tool-view" },
    html.h1({ className: "sr-only" }, "Text Diff"),
    html.div(
      { className: "tool-main" },
      html.section(
        { className: "hero", "aria-label": "Texts to compare" },
        html.div({ className: "diff-inputs" }, before.node, after.node),
        html.div(
          { className: "button-group diff-actions" },
          ignoreButtons.map((button) => button.node),
          swapButton,
          clearButton,
          ToolButton("Load sample", () => setTexts(SAMPLE)),
        ),
        errorNote,
      ),
      results,
      diffStatus,
      liveStatus,
    ),
  );
  narrow?.addEventListener("change", redraw);
  onCleanup(node, () => {
    narrow?.removeEventListener("change", redraw);
    copier.clear();
  });
  render();
  return { node, render };
}
