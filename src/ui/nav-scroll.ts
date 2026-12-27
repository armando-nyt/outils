import { onCleanup } from "chico";

/**
 * For a row that scrolls sideways when it does not fit: marks the ends that
 * have more, for the stylesheet. Returns a function that scrolls the current
 * item into view, which also runs when the row's size changes.
 */
export function keepInView(row: HTMLElement, getCurrent: () => Element | null): () => void {
  function markEnds(): void {
    const hidden = row.scrollWidth - row.clientWidth;
    row.toggleAttribute("data-more-before", row.scrollLeft > 1);
    row.toggleAttribute("data-more-after", row.scrollLeft < hidden - 1);
  }

  /** Moves only the row. scrollIntoView() could move the page too. */
  function reveal(): void {
    const current = getCurrent();
    if (current) {
      const rowBox = row.getBoundingClientRect();
      const box = current.getBoundingClientRect();
      row.scrollLeft += box.left + box.width / 2 - (rowBox.left + rowBox.width / 2);
    }
    markEnds();
  }

  row.addEventListener("scroll", markEnds, { passive: true });
  // Its first call comes once the row is on the page and has a size.
  const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(reveal);
  observer?.observe(row);
  onCleanup(row, () => {
    row.removeEventListener("scroll", markEnds);
    observer?.disconnect();
  });
  return reveal;
}
