import { html } from "chico";

const TOKEN =
  /(?<string>"(?:[^"\\]|\\.)*")(?<colon>\s*:)?|(?<number>-?\d[\d.eE+-]*)|(?<boolean>true|false)|(?<null>null)/g;

/** Formatted JSON with its parts coloured. The text itself is unchanged. */
export function HighlightedJson(text: string): HTMLElement {
  const parts: Array<string | HTMLElement> = [];
  let end = 0;
  for (const match of text.matchAll(TOKEN)) {
    const { string, colon = "", number, boolean } = match.groups ?? {};
    const token = colon ? match[0].slice(0, -colon.length) : match[0];
    const kind = string ? "string" : number ? "number" : boolean ? "boolean" : "null";
    parts.push(
      text.slice(end, match.index),
      html.span({ className: colon ? "json-key" : `json-value is-${kind}` }, token),
      colon,
    );
    end = match.index + match[0].length;
  }
  return html.code(parts, text.slice(end));
}
