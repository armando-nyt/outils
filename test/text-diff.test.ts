// @vitest-environment jsdom
import { replace } from "chico";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TextDiff } from "../src/ui/text-diff.js";

let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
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
  type("after", "\n".repeat(50_001));
  expect(host.querySelector(".hero .field-error")?.textContent).toContain("Too large");
  expect(host.querySelector<HTMLElement>(".diff-results")?.hidden).toBe(true);
  click("Clear");
  expect(host.querySelector(".hero .field-error")?.textContent).toBe("");
});

test("Copy patch copies the change from Before to After, with what is ignored on screen", async () => {
  const button = () =>
    [...host.querySelectorAll("button")].find(
      (el) => el.getAttribute("aria-label") === "Copy patch",
    );
  type("before", "A\nb\n");
  type("after", "A\nb\n");
  expect(button()?.disabled).toBe(true);
  type("after", "a\nb\n");
  click("Ignore case");
  expect(headline()).toBe("No differences");
  click("Copy patch");
  await vi.waitFor(() => expect(button()?.textContent).toBe("Copied"));
  expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
    "--- a/file.txt\n+++ b/file.txt\n@@ -1,2 +1,2 @@\n-A\n+a\n b\n",
  );
  type("after", "c\n");
  expect(button()?.textContent).toBe("Copy patch");
});

test("each line has its numbers and says whether it was removed or added", () => {
  type("before", "same\nx: 1\n");
  type("after", "new\nsame\nx: 2\n");
  const rows = () =>
    [...host.querySelectorAll("tr")].map((row) =>
      [...row.cells].map((cell) => cell.textContent).join("|"),
    );
  expect(rows()).toEqual(["|||1|+Added|new", "1||same|2||same", "2|−Removed|x: 1|3|+Added|x: 2"]);
  click("One column");
  expect(rows()).toEqual(["|1|+Added|new", "1|2||same", "2||−Removed|x: 1", "|3|+Added|x: 2"]);
});

test("a very long line is drawn whole, and replaces the diff before it", () => {
  type("before", "old");
  type("after", "older");
  const unchanged = "word ".repeat(70_000);
  const hidden = "\u00a0".repeat(70_000);
  const changed = (word: string) => `${word} same `.repeat(20_000);
  type("before", `${unchanged}\n${hidden}\n${changed("a")}1`);
  type("after", `${unchanged}\n${hidden}\n${changed("b")}2`);
  expect(texts()).toEqual([
    unchanged,
    unchanged,
    hidden,
    hidden,
    `${changed("a")}1`,
    `${changed("b")}2`,
  ]);
  expect(host.querySelectorAll(".diff-table span").length).toBeLessThan(60_000);
});

test("a joiner that was added is named, but not one that belongs in the text", () => {
  type("before", "foo\nuser name\n👩‍💻 a\n");
  type("after", "foo\u200d\nuser\u200c name\n👩‍💻 b\n");
  const codes = [...host.querySelectorAll(".diff-hidden")].map((el) =>
    el.getAttribute("data-code"),
  );
  expect(codes).toEqual(["U+200D", "U+200C"]);
});

test("the result is announced from an element that is always there", () => {
  const status = [...host.querySelectorAll<HTMLElement>("[role=status]")].filter(
    (el) => !el.closest("[hidden]"),
  );
  type("before", "a");
  type("after", "b");
  expect(status.map((el) => el.textContent)).toContain("1 line added, 1 removed");
});

test.each([
  ["hidden characters, then spaces at the end", `${"\u00a0".repeat(6_000)}x   `],
  ["spaces and tabs in turn", `x${"\t ".repeat(80_000)}`],
  ["hidden characters between changed words", "a\u200b b\u200b ".repeat(4_000)],
])("text stays exact with too many marks to draw: %s", (_, line) => {
  type("before", "x");
  type("after", line);
  expect(texts()[1]).toBe(line);
});
