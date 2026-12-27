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
  click("Base64");
  type(encoded(), "fn5+");
  expect(plain().value).toBe("~~~");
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

test("one very long line at the limit is converted whole, and its result can be edited", () => {
  const line = "é".repeat(499_999);
  type(plain(), line);
  expect(encoded().value).toBe(`${"w6nDqcOp".repeat(166_666)}w6k=`);
  click("URL");
  expect(encoded().value).toBe("%C3%A9".repeat(499_999));
  type(encoded(), `${encoded().value}a`);
  expect(plain().value).toBe(`${line}a`);
});

test.each<[string, "plain" | "encoded", string]>([
  ["characters", "plain", "a".repeat(1_000_001)],
  ["bytes", "plain", "é".repeat(500_001)],
  ["decoded bytes", "encoded", "YWFh".repeat(333_334)],
  ["encoded characters", "encoded", "\n".repeat(4_000_001)],
])("too many %s on the %s side are refused", (_, side, value) => {
  const [field, other] = side === "plain" ? [plain(), encoded()] : [encoded(), plain()];
  type(field, "Zm9v");
  type(field, value);
  expect(text(`#encode-${side}-error`)).toContain("Too large");
  expect(field.value).toBe(value);
  expect(other.value).toBe("");
  click("Clear");
  expect(text(`#encode-${side}-error`)).toBe("");
  expect(field.value).toBe("");
});

test.each<[string, "plain" | "encoded", string, string]>([
  ["Base64", "plain", "a".repeat(1_000_000), "a"],
  ["Hex", "encoded", "61".repeat(1_000_000), "61"],
  ["URL", "encoded", "%61".repeat(1_000_000), "a"],
  // Line breaks do not count, up to four million characters in all.
  ["Base64", "encoded", "YWFh\n".repeat(333_333).padEnd(4_000_000, "\n"), "\n"],
])("%s: exactly the most the %s side can hold, then one more", (format, side, most, more) => {
  const field = side === "plain" ? plain : encoded;
  click(format);
  type(field(), most);
  expect(text(`#encode-${side}-error`)).toBe("");
  type(field(), most + more);
  expect(text(`#encode-${side}-error`)).toContain("Too large");
});

test("choosing the format that is offered reads the pasted text, as its button does", () => {
  type(encoded(), "d41d8cd98f00b204e9800998ecf8427e");
  click("Hex");
  expect(encoded().value).toBe("d41d8cd98f00b204e9800998ecf8427e");
  expect(hex().value).toBe("d41d8cd98f00b204e9800998ecf8427e");
});

test("a change of format drops what was said about the text before it", async () => {
  type(encoded(), "cafe");
  click("Copy bytes as hex");
  await vi.waitFor(() => expect(button("Copy bytes as hex").textContent).toBe("Copied"));
  click("URL");
  expect(query(".encode-suggestion").hidden).toBe(true);
  expect(button("Copy bytes as hex").textContent).toBe("Copy hex");
  type(encoded(), "+%FF");
  expect(text("#encode-encoded-note")).toContain("it can mean a space");
  click("Hex");
  expect(text("#encode-encoded-note")).toBe("");
});

test("each field is described by its own error and note", () => {
  for (const side of ["plain", "encoded"]) {
    expect(query(`#encode-${side}`).getAttribute("aria-describedby")).toBe(
      `encode-${side}-error encode-${side}-note`,
    );
  }
});

test("messages are announced from elements that are always there", () => {
  const notes = [...host.querySelectorAll("[role=status], [role=alert]")];
  type(encoded(), "//4");
  type(encoded(), "!");
  expect([...host.querySelectorAll("[role=status], [role=alert]")]).toEqual(notes);
});
