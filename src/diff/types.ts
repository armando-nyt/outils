export type DiffOptions = {
  readonly ignoreWhitespace?: boolean;
  readonly ignoreCase?: boolean;
  /** Pasted text often lacks the last line break, which would mark that line as changed. */
  readonly ignoreFinalNewline?: boolean;
};

/** A stretch of a line. `changed` marks the words that differ from the line beside it. */
export type DiffPart = { readonly text: string; readonly changed: boolean };

export type DiffLine = {
  /** Counted from 1. */
  readonly number: number;
  /** Without the line break. */
  readonly text: string;
  readonly parts: readonly DiffPart[];
  /** True only for a last line that does not end in a line break. */
  readonly missingNewline: boolean;
};

/**
 * One step through both texts. An unchanged row has both lines. A changed row has
 * the line removed, the line added, or both when one stands in for the other.
 */
export type DiffRow =
  | { readonly changed: false; readonly before: DiffLine; readonly after: DiffLine }
  | { readonly changed: true; readonly before: DiffLine; readonly after: DiffLine | null }
  | { readonly changed: true; readonly before: null; readonly after: DiffLine };

export type TextDiff = {
  readonly rows: readonly DiffRow[];
  readonly added: number;
  readonly removed: number;
};

/** Rows to show, or a run of unchanged rows far enough from any change to hide. */
export type DiffSection = { readonly folded: boolean; readonly rows: readonly DiffRow[] };
