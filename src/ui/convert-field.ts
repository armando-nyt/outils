import { html } from "chico";
import { setText, setValue } from "./view.js";

/** One side of a converter: a text field with its label, its error and a note. */
export function ConvertField(options: {
  id: string;
  className: string;
  rows: number;
  isMain?: boolean;
  onInput: (text: string) => void;
}) {
  const { id, className, rows, isMain = false, onInput } = options;
  const label = html.label({ htmlFor: id, className: "field-label" });
  const error = html.p({ id: `${id}-error`, className: "field-error", role: "alert" });
  const note = html.p({ id: `${id}-note`, className: "field-hint", role: "status" });
  const input = html.textarea({
    id,
    "data-main-field": isMain ? "" : undefined,
    "aria-describedby": `${error.id} ${note.id}`,
    rows,
    spellcheck: false,
    autocomplete: "off",
    autocapitalize: "off",
    oninput: () => onInput(input.value),
  });
  return {
    label,
    input,
    error,
    note,
    render(state: { text: string; error: string; note: string }): void {
      const isInvalid = state.error !== "";
      setValue(input, state.text);
      input.className = `text-input ${className}${isInvalid ? " is-invalid" : ""}`;
      input.setAttribute("aria-invalid", String(isInvalid));
      setText(error, state.error);
      setText(note, state.note);
    },
  };
}
