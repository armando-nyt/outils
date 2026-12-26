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
const HIDDEN = /(?![\t \u200c\u200d])[\p{Cc}\p{Cf}\p{Z}]|(?<=[ -~])[\u200c\u200d]/gu;

/** Marked pieces in one line and in the table. Past these, text is drawn plain: each piece slows the page. */
const MAX_LINE_PIECES = 5_000;
const MAX_TABLE_PIECES = 50_000;

function formatCode(character: string): string {
  return `U+${character.codePointAt(0)?.toString(16).toUpperCase().padStart(4, "0")}`;
}

type Content = Array<string | HTMLElement>;

/** Text with each run of spaces and each tab marked. */
function markedSpaces(text: string): Content {
  const pieces = text.match(/\t| +|[^\t ]+/g) ?? [];
  if (pieces.length > MAX_LINE_PIECES) return [text];
  return pieces.map((piece) => {
    if (!/^[\t ]/.test(piece)) return piece;
    const mark = piece === "\t" ? "→" : "·".repeat(piece.length);
    return html.span({ className: "diff-space", "data-mark": mark }, piece);
  });
}

/** Draws lines with their changed words, changed spaces and hidden characters marked. */
function createLineWriter() {
  let tablePieces = MAX_TABLE_PIECES;

  return function lineContent({ text, parts }: DiffLine, isChanged: boolean): Content {
    const contentEnd = text.trimEnd().length;
    // Looked for in the whole line, because what comes before a joiner decides whether it belongs.
    const hidden = text.matchAll(HIDDEN);
    let nextHidden = hidden.next().value;
    let linePieces = MAX_LINE_PIECES;

    function draw(start: number, end: number, marksSpaces: boolean): Content {
      const content: Content = [];
      let at = start;
      const addText = (to: number) => {
        if (to > at)
          content.push(...(marksSpaces ? markedSpaces(text.slice(at, to)) : [text.slice(at, to)]));
        at = to;
      };
      while (nextHidden && nextHidden.index < end) {
        if (content.length >= linePieces) {
          nextHidden = undefined;
          break;
        }
        const [character] = nextHidden;
        addText(nextHidden.index);
        content.push(
          html.span({ className: "diff-hidden", "data-code": formatCode(character) }, character),
        );
        at += character.length;
        nextHidden = hidden.next().value;
      }
      addText(end);
      return content;
    }

    const line: Content = [];
    let start = 0;
    for (const part of parts) {
      if (Math.min(linePieces, tablePieces) <= 0) {
        line.push(text.slice(start));
        break;
      }
      // Marks go where spaces matter: in a changed stretch of only spaces, and at the line's end.
      const end = start + part.text.length;
      const split = Math.max(start, Math.min(end, contentEnd));
      const content = [
        ...draw(start, split, part.changed && part.text.trim() === ""),
        ...draw(split, end, isChanged),
      ];
      line.push(...(part.changed ? [html.span({ className: "diff-word" }, content)] : content));
      linePieces -= content.length;
      tablePieces -= content.length;
      start = end;
    }
    return line;
  };
}

const MARKS = {
  same: { text: "", label: undefined },
  removed: { text: "−", label: "Removed" },
  added: { text: "+", label: "Added" },
} as const;

type Kind = keyof typeof MARKS;
type LineWriter = ReturnType<typeof createLineWriter>;

function numberCell(line: DiffLine | null, kind: Kind): HTMLElement {
  return html.td({ className: `diff-number is-${kind}` }, line?.number);
}

function textCells(line: DiffLine | null, kind: Kind, write: LineWriter): HTMLElement[] {
  const { text, label } = MARKS[kind];
  return [
    html.td(
      { className: `diff-mark is-${kind}` },
      label && html.span({ "aria-hidden": true }, text),
      label && html.span({ className: "sr-only" }, label),
    ),
    html.td({ className: `diff-text is-${kind}` }, line && write(line, kind !== "same")),
  ];
}

function PairRow({ changed, before, after }: DiffRow, write: LineWriter): HTMLElement {
  const beforeKind = changed && before ? "removed" : "same";
  const afterKind = changed && after ? "added" : "same";
  return html.tr(
    numberCell(before, beforeKind),
    textCells(before, beforeKind, write),
    numberCell(after, afterKind),
    textCells(after, afterKind, write),
  );
}

function LineRow({ kind, line, row }: UnifiedLine, write: LineWriter): HTMLElement {
  return html.tr(
    numberCell(kind === "added" ? null : row.before, kind),
    numberCell(kind === "removed" ? null : row.after, kind),
    textCells(line, kind, write),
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
  const write = createLineWriter();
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
        if (entry.type === "pair") return PairRow(entry.row, write);
        if (entry.type === "line") return LineRow(entry.line, write);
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
