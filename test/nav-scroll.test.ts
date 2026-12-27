// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { keepInView } from "../src/ui/nav-scroll.js";

afterEach(() => vi.restoreAllMocks());

test("scrolls the current item to the middle and marks the ends that have more", () => {
  const row = document.createElement("nav");
  const current = document.createElement("a");
  row.append(current);
  // jsdom has no layout: a row 100 wide holding 300, with the item at 180 to 220.
  Object.defineProperties(row, { scrollWidth: { value: 300 }, clientWidth: { value: 100 } });
  row.getBoundingClientRect = () => new DOMRect(0, 0, 100, 20);
  current.getBoundingClientRect = () => new DOMRect(180 - row.scrollLeft, 0, 40, 20);
  const ends = () => [row.hasAttribute("data-more-before"), row.hasAttribute("data-more-after")];

  let shown: Element | null = null;
  const reveal = keepInView(row, () => shown);
  reveal();
  expect(ends()).toEqual([false, true]);
  shown = current;
  reveal();
  expect(row.scrollLeft).toBe(150);
  expect(ends()).toEqual([true, true]);
  row.scrollLeft = 200;
  row.dispatchEvent(new Event("scroll"));
  expect(ends()).toEqual([true, false]);
});
