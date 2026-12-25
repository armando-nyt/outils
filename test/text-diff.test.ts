// @vitest-environment jsdom
import { replace } from "chico";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TextDiff } from "../src/ui/text-diff.js";

let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  replace(host, TextDiff().node);
});

afterEach(() => {
  replace(host);
  host.remove();
  vi.unstubAllGlobals();
});

const field = (side: "before" | "after") =>
  host.querySelector<HTMLTextAreaElement>(`#diff-${side}`) as HTMLTextAreaElement;

function type(side: "before" | "after", text: string, inputType = "insertText"): void {
  field(side).value = text;
  field(side).dispatchEvent(new InputEvent("input", { bubbles: true, inputType }));
}

function click(label: string): void {
  const button = [...host.querySelectorAll("button")].find((el) => el.textContent === label);
  if (!button) throw new Error(`Missing button "${label}"`);
  button.click();
}

const headline = () => host.querySelector(".headline")?.textContent;
const notes = () => host.querySelector(".diff-notes")?.textContent;
const texts = () => [...host.querySelectorAll(".diff-text")].map((cell) => cell.textContent);
const words = () => [...host.querySelectorAll(".diff-word")].map((word) => word.textContent);

test("shows a result once both sides have text", () => {
  const results = host.querySelector<HTMLElement>(".diff-results");
  type("before", "a\nport: 80\n");
  expect(results?.hidden).toBe(true);
  type("after", "a\nport: 443\nb\n");
  expect(results?.hidden).toBe(false);
  expect(headline()).toBe("2 lines added, 1 removed");
  expect(words()).toEqual(["80", "443"]);
  expect(texts()).toEqual(["a", "a", "port: 80", "port: 443", "", "b"]);
});

test("one column lists removed lines, then added ones", () => {
  type("before", "x: 1\ny: 1\n");
  type("after", "x: 2\ny: 2\n");
  click("One column");
  expect(texts()).toEqual(["x: 1", "y: 1", "x: 2", "y: 2"]);
  expect(host.querySelector("[aria-pressed=true]")?.textContent).toBe("One column");
});

test("starts in one column on a narrow screen and follows its width until a choice is made", () => {
  const narrow = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal("matchMedia", () => narrow);
  replace(host, TextDiff().node);
  click("Load sample");
  const layout = () => host.querySelector<HTMLElement>(".diff-table")?.dataset.layout;
  expect(layout()).toBe("unified");
  narrow.matches = false;
  narrow.dispatchEvent(new Event("change"));
  expect(layout()).toBe("split");
  click("One column");
  narrow.dispatchEvent(new Event("change"));
  expect(layout()).toBe("unified");
});

test("pasting into Before moves on to an empty After", () => {
  field("before").focus();
  type("before", "typed");
  expect(document.activeElement).toBe(field("before"));
  type("before", "pasted", "insertFromPaste");
  expect(document.activeElement).toBe(field("after"));
  type("after", "b", "insertFromPaste");
  field("before").focus();
  type("before", "again", "insertFromPaste");
  expect(document.activeElement).toBe(field("before"));
});

test("a last line break is mentioned, not counted", () => {
  type("before", "a");
  type("after", "a\n");
  expect(headline()).toBe("No differences");
  expect(notes()).toBe("Only After ends with a line break.");
  expect(host.querySelector("table")).toBeNull();
});

test("ignoring whitespace and case, and swapping", () => {
  type("before", "Key:  1\n");
  type("after", "key: 1\nb\n");
  expect(headline()).toBe("2 lines added, 1 removed");
  click("Ignore whitespace");
  click("Ignore case");
  expect(headline()).toBe("1 line added");
  expect(notes()).toContain("Ignoring whitespace and case");
  click("Swap");
  expect(headline()).toBe("1 line removed");
  expect(field("before").value).toBe("key: 1\nb\n");
});

test("long unchanged stretches fold, and open without losing keyboard focus", () => {
  const same = Array.from({ length: 20 }, (_, i) => `${i}\n`).join("");
  type("before", `${same}a\n`);
  type("after", `${same}b\n`);
  expect(texts()).not.toContain("0");
  click("Show 17 unchanged lines");
  expect(texts()).toContain("0");
  expect(document.activeElement).toBe(host.querySelector("table"));
});

test("a very long diff is drawn in steps", () => {
  type("before", "a");
  type("after", Array.from({ length: 2500 }, (_, i) => `n${i}`).join("\n"));
  expect(headline()).toBe("2,500 lines added, 1 removed");
  expect(host.querySelectorAll(".diff-text")).toHaveLength(4000);
  click("Show 500 more of 500 remaining rows");
  expect(host.querySelectorAll(".diff-text")).toHaveLength(5000);
});

test("spaces that changed and hidden characters are marked, and the text stays exact", () => {
  type("before", "a b\nend\nzero\n👩‍💻 x\n");
  type("after", "a\tb\nend  \nze\u200bro\n👩‍💻 y\n");
  const marks = (selector: string, name: string) =>
    [...host.querySelectorAll(selector)].map((el) => el.getAttribute(name));
  expect(marks(".diff-space", "data-mark")).toEqual(["·", "→", "··"]);
  expect(marks(".diff-hidden", "data-code")).toEqual(["U+200B"]);
  expect(texts()).toContain("ze\u200bro");
  expect(texts()).toContain("end  ");
});

test("text that looks like markup is shown as text", () => {
  type("before", "<b>a</b>\n");
  type("after", "<b>c</b>\n");
  expect(texts()).toEqual(["<b>a</b>", "<b>c</b>"]);
  expect(host.querySelector("b")).toBeNull();
});

test("texts that are too large are refused with a reason", () => {
  type("before", "a");
  type("after", "\n".repeat(50_000));
  expect(host.querySelector(".hero .field-error")?.textContent).toContain("Too large");
  expect(host.querySelector<HTMLElement>(".diff-results")?.hidden).toBe(true);
  click("Clear");
  expect(host.querySelector(".hero .field-error")?.textContent).toBe("");
});
