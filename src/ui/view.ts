/** A view: its node, and a render() that copies its state to the screen. */
export type View = { node: HTMLElement; render: () => void };

/** Writes text only when it differs, so live regions and selections stay put. */
export function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

/** Writes a field's value only when it differs, so the caret stays put. */
export function setValue(field: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  if (field.value !== value) field.value = value;
}
