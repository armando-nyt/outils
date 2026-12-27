// @vitest-environment jsdom
import { replace } from "chico";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Encoder } from "../src/ui/encoder.js";

let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
  replace(host, Encoder().node);
});

afterEach(() => {
  replace(host);
  host.remove();
});

const query = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector) as T;
const plain = () => query<HTMLTextAreaElement>("#encode-plain");
const encoded = () => query<HTMLTextAreaElement>("#encode-encoded");
const hex = () => query<HTMLTextAreaElement>(".encode-hex textarea");
const text = (selector: string) => query(selector).textContent;

function type(field: HTMLTextAreaElement, value: string): void {
  field.value = value;
  field.dispatchEvent(new InputEvent("input", { bubbles: true }));
}

function button(label: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find(
    (el) => el.getAttribute("aria-label") === label || el.textContent === label,
  );
  if (!found) throw new Error(`Missing button "${label}"`);
  return found;
}
const click = (label: string) => button(label).click();

test("editing either side updates the other, without rewriting the one being edited", () => {
  type(plain(), "foobar");
  expect(encoded().value).toBe("Zm9vYmFy");
  type(encoded(), " Zm9v\nYg");
  expect(plain().value).toBe("foob");
  expect(encoded().value).toBe(" Zm9v\nYg");
  type(plain(), "");
  expect(encoded().value).toBe("");
});

test("changing the format encodes the plain text again", () => {
  type(plain(), "a b?");
  click("URL");
  expect(encoded().value).toBe("a%20b%3F");
  expect(text("[aria-pressed=true]")).toBe("URL");
  click("Hex");
  expect(encoded().value).toBe("6120623f");
  type(encoded(), "6869");
  click("Base64URL");
  expect(plain().value).toBe("hi");
  expect(encoded().value).toBe("aGk");
});

test("an error keeps what was typed and clears the other side", () => {
  type(plain(), "old");
  type(encoded(), "Zm9v!");
  expect(encoded().value).toBe("Zm9v!");
  expect(encoded().getAttribute("aria-invalid")).toBe("true");
  expect(text("#encode-encoded-error")).toBe("Character 5, “!”, is not valid Base64.");
  expect(plain().value).toBe("");

  type(plain(), "a\ud83d");
  expect(encoded().value).toBe("");
  expect(text("#encode-encoded-error")).toBe("");
  expect(text("#encode-plain-error")).toContain("Character 2 is half of a character");
});

test("changing the format reads encoded text that was invalid again", () => {
  type(encoded(), "a%20b");
  click("URL");
  expect(encoded().value).toBe("a%20b");
  expect(plain().value).toBe("a b");
});

test("bytes that are not text are shown as hex, and survive a change of format", async () => {
  type(encoded(), "//4=");
  expect(plain().value).toBe("");
  expect(text("#encode-plain-note")).toBe("These 2 bytes are not UTF-8 text. Shown as hex:");
  expect(query(".encode-hex").hidden).toBe(false);
  expect(hex().value).toBe("fffe");
  click("Copy bytes as hex");
  expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("fffe");
  click("URL");
  expect(encoded().value).toBe("%FF%FE");
  expect(hex().value).toBe("fffe");
  type(plain(), "a");
  expect(query(".encode-hex").hidden).toBe(true);
  expect(encoded().value).toBe("a");
});

test("another format is offered, never chosen, and reads the same text", () => {
  type(encoded(), "cafe");
  expect(text("[aria-pressed=true]")).toBe("Base64");
  expect(text("#encode-encoded-note")).toBe("This looks like it could be Hex.");
  type(encoded(), "48656c6c6f");
  button("Read as Hex").focus();
  click("Read as Hex");
  expect(encoded().value).toBe("48656c6c6f");
  expect(plain().value).toBe("Hello");
  expect(query(".encode-suggestion").hidden).toBe(true);
  expect(document.activeElement).toBe(button("Hex"));
});

test("nothing is offered for text the tool encoded itself", () => {
  type(plain(), "i·");
  expect(query(".encode-suggestion").hidden).toBe(true);
});

test("a plus sign in URL encoding is kept and mentioned", () => {
  click("URL");
  type(encoded(), "a+b");
  expect(plain().value).toBe("a+b");
  expect(text("#encode-encoded-note")).toContain("it can mean a space");
  type(encoded(), "a%2Bb");
  expect(text("#encode-encoded-note")).toBe("");
});

test("each Copy button copies its own side exactly", async () => {
  expect(button("Copy plain text").disabled).toBe(true);
  type(encoded(), " YQ0KYg ");
  click("Copy plain text");
  expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("a\r\nb");
  expect(text("#encode-plain-note")).toContain("Copy keeps them");
  click("Copy encoded text");
  expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith(" YQ0KYg ");
  await vi.waitFor(() => expect(button("Copy encoded text").textContent).toBe("Copied"));
  type(encoded(), "YQ");
  expect(button("Copy encoded text").textContent).toBe("Copy");
});

test("showing copy feedback does not move the caret in text with carriage returns", async () => {
  type(encoded(), "YQ0KYg==");
  plain().setSelectionRange(1, 1);
  click("Copy plain text");
  await vi.waitFor(() => expect(button("Copy plain text").textContent).toBe("Copied"));
  expect(plain().selectionStart).toBe(1);
});

test("one very long line at the limit is converted whole, both ways", () => {
  type(plain(), "é".repeat(1_000_000));
  expect(encoded().value).toBe(`${"w6nDqcOp".repeat(333_333)}w6k=`);
  type(encoded(), "Zm9v".repeat(250_000));
  expect(plain().value).toBe("foo".repeat(250_000));
});

test.each([["plain"], ["encoded"]])("too much text on the %s side is refused", (side) => {
  const field = side === "plain" ? plain : encoded;
  type(field(), "a".repeat(1_000_001));
  expect(text(`#encode-${side}-error`)).toContain("Too large");
  expect((side === "plain" ? encoded() : plain()).value).toBe("");
  click("Clear");
  expect(text(`#encode-${side}-error`)).toBe("");
  expect(field().value).toBe("");
});

test("messages are announced from elements that are always there", () => {
  const notes = [...host.querySelectorAll("[role=status], [role=alert]")];
  type(encoded(), "//4");
  type(encoded(), "!");
  expect([...host.querySelectorAll("[role=status], [role=alert]")]).toEqual(notes);
});
