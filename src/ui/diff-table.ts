import { html } from "chico";
import {
  type DiffLine,
  type DiffRow,
  type DiffSection,
  type UnifiedLine,
  unifyRows,
} from "../diff/index.js";

export type DiffLayout = "split" | "unified";

/** Rows drawn before the rest wait behind a button. Drawing is the slow part of a large diff. */
export const ROWS_PER_PAGE = 2000;

type Entry =
  | { type: "pair"; row: DiffRow }
  | { type: "line"; line: UnifiedLine }
  | { type: "fold"; section: DiffSection };

function toEntries(
  sections: readonly DiffSection[],
  unfolded: ReadonlySet<DiffSection>,
  layout: DiffLayout,
): Entry[] {
  return sections.flatMap((section): Entry[] => {
    if (section.folded && !unfolded.has(section)) return [{ type: "fold", section }];
    return layout === "split"
      ? section.rows.map((row) => ({ type: "pair", row }))
      : unifyRows(section.rows).map((line) => ({ type: "line", line }));
  });
}

// Control and format characters and unusual spaces: they have no width or pass for a space.
// Joiners are left alone inside emoji and non-Latin words, where they belong.
const HIDDEN = String.raw`(?![\t \u200c\u200d])[\p{Cc}\p{Cf}\p{Z}]|(?<=[ -~])[\u200c\u200d]`;
const PIECES = new RegExp(String.raw`(?<hidden>${HIDDEN})|\t| +|(?:(?!${HIDDEN})[^\t ])+`, "gu");

function formatCode(character: string): string {
  return `U+${character.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")}`;
}

/** Text with its hidden characters named and, where asked, its spaces and tabs marked. */
function visibleText(text: string, marksSpaces: boolean): Array<string | HTMLElement> {
  return Array.from(text.matchAll(PIECES), ({ 0: piece, groups }) => {
    if (groups?.hidden) {
      return html.span({ className: "diff-hidden", "data-code": formatCode(piece) }, piece);
    }
    if (!marksSpaces || !/^[\t ]/.test(piece)) return piece;
    const mark = piece === "\t" ? "→" : "·".repeat(piece.length);
    return html.span({ className: "diff-space", "data-mark": mark }, piece);
  });
}

function lineContent({ text, parts }: DiffLine, isChanged: boolean): Array<string | HTMLElement> {
  const contentEnd = text.trimEnd().length;
  let start = 0;
  return parts.flatMap((part): Array<string | HTMLElement> => {
    // Marks go where spaces matter: in a changed stretch of only spaces, and at the line's end.
    const split = Math.max(0, Math.min(part.text.length, contentEnd - start));
    start += part.text.length;
    const marksAll = part.changed && part.text.trim() === "";
    const content = [
      ...visibleText(part.text.slice(0, split), marksAll),
      ...visibleText(part.text.slice(split), isChanged),
    ];
    return part.changed ? [html.span({ className: "diff-word" }, content)] : content;
  });
}

const MARKS = {
  same: { text: "", label: undefined },
  removed: { text: "−", label: "Removed" },
  added: { text: "+", label: "Added" },
} as const;

type Kind = keyof typeof MARKS;

function numberCell(line: DiffLine | null, kind: Kind): HTMLElement {
  return html.td({ className: `diff-number is-${kind}` }, line?.number);
}

function textCells(line: DiffLine | null, kind: Kind): HTMLElement[] {
  const { text, label } = MARKS[kind];
  return [
    html.td(
      { className: `diff-mark is-${kind}` },
      label && html.span({ "aria-hidden": true }, text),
      label && html.span({ className: "sr-only" }, label),
    ),
    html.td({ className: `diff-text is-${kind}` }, line && lineContent(line, kind !== "same")),
  ];
}

function PairRow({ changed, before, after }: DiffRow): HTMLElement {
  const beforeKind = changed && before ? "removed" : "same";
  const afterKind = changed && after ? "added" : "same";
  return html.tr(
    numberCell(before, beforeKind),
    textCells(before, beforeKind),
    numberCell(after, afterKind),
    textCells(after, afterKind),
  );
}

function LineRow({ kind, line, row }: UnifiedLine): HTMLElement {
  return html.tr(
    numberCell(kind === "added" ? null : row.before, kind),
    numberCell(kind === "removed" ? null : row.after, kind),
    textCells(line, kind),
  );
}

export function DiffTable(options: {
  sections: readonly DiffSection[];
  unfolded: ReadonlySet<DiffSection>;
  layout: DiffLayout;
  limit: number;
  onUnfold: (section: DiffSection) => void;
  onShowMore: () => void;
}): HTMLElement {
  const { sections, unfolded, layout, limit, onUnfold, onShowMore } = options;
  const entries = toEntries(sections, unfolded, layout);
  const columns = layout === "split" ? 6 : 4;
  const number = () => html.col({ className: "diff-number" });
  const mark = () => html.col({ className: "diff-mark" });

  function ButtonRow(text: string, onclick: () => void): HTMLElement {
    return html.tr(
      html.td(
        { className: "diff-fold-cell", colSpan: columns },
        html.button({ type: "button", className: "diff-fold", onclick }, text),
      ),
    );
  }

  const rest = entries.length - limit;
  return html.table(
    { className: "diff-table", "data-layout": layout, tabIndex: -1 },
    html.caption({ className: "sr-only" }, "Differences, line by line"),
    layout === "split"
      ? html.colgroup(number(), mark(), html.col(), number(), mark(), html.col())
      : html.colgroup(number(), number(), mark(), html.col()),
    html.tbody(
      entries.slice(0, limit).map((entry) => {
        if (entry.type === "pair") return PairRow(entry.row);
        if (entry.type === "line") return LineRow(entry.line);
        const { section } = entry;
        const count = section.rows.length;
        return ButtonRow(`Show ${count.toLocaleString()} unchanged ${plural(count)}`, () =>
          onUnfold(section),
        );
      }),
      rest > 0 &&
        ButtonRow(
          `Show ${Math.min(rest, ROWS_PER_PAGE).toLocaleString()} more of ${rest.toLocaleString()} remaining rows`,
          onShowMore,
        ),
    ),
  );
}

export function plural(count: number): string {
  return count === 1 ? "line" : "lines";
}
