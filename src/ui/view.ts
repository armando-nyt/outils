/** A view: its node, and a render() that copies its state to the screen. */
export type View = { node: HTMLElement; render: () => void };

/**
 * Focuses the field marked `data-main-field` and selects its text, so a paste
 * replaces it. Touch devices are left alone: focus would open the keyboard.
 */
export function focusMainField(root: ParentNode): void {
  if (window.matchMedia?.("(pointer: coarse)").matches) return;
  const field = root.querySelector<HTMLInputElement | HTMLTextAreaElement>("[data-main-field]");
  field?.focus({ preventScroll: true });
  field?.select();
}

/** Writes text only when it differs, so live regions and selections stay put. */
export function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

const LONGEST_IPV4 = "255.255.255.255".length;

/** Tells the stylesheet how long a field's text is, so the field can fit it. */
export function fitToText(field: HTMLInputElement): void {
  const length = String(Math.max(1, field.value.length));
  if (field.style.getPropertyValue("--chars") !== length) {
    field.style.setProperty("--chars", length);
    field.toggleAttribute("data-long", field.value.length > LONGEST_IPV4);
  }
}

/** Writes a field's value only when it differs, so the caret stays put. */
export function setValue(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  if (field.value !== value) field.value = value;
}
