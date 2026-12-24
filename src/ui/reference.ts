import { html } from "chico";

/** A side column of terms and what they mean. A term may be a button that uses it. */
export function Reference(options: {
  title: string;
  label?: string;
  rows: ReadonlyArray<{ term: string | HTMLElement; meaning: string | HTMLElement }>;
}): HTMLElement {
  const { title, label = title, rows } = options;
  return html.aside(
    { className: "reference", "aria-label": label },
    html.h2({ className: "panel-title" }, title),
    html.dl(
      rows.map(({ term, meaning }) =>
        html.div(
          { className: "reference-row" },
          html.dt(typeof term === "string" ? html.code(term) : term),
          html.dd(meaning),
        ),
      ),
    ),
  );
}
