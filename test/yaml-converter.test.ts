// @vitest-environment jsdom
import { replace } from "chico";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { YamlConverter } from "../src/ui/yaml-converter.js";

let host: HTMLDivElement;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
  replace(host, YamlConverter().node);
});

afterEach(() => {
  replace(host);
  host.remove();
});

const query = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector) as T;
const yaml = () => query<HTMLTextAreaElement>("#yaml-yaml");
const json = () => query<HTMLTextAreaElement>("#yaml-json");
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

test("editing either side updates the other, without rewriting the one being edited", () => {
  type(yaml(), "a:   1");
  expect(json().value).toBe('{\n  "a": 1\n}');
  type(json(), '{"a":[2]}');
  expect(yaml().value).toBe("a:\n  - 2\n");
  expect(json().value).toBe('{"a":[2]}');
  type(json(), " ");
  expect(yaml().value).toBe("");
  expect(text("#yaml-json-error")).toBe("");
});

test("an error is shown at the side it is on, keeps its text and clears the other", () => {
  type(yaml(), "a: 1");
  type(yaml(), "a: *b");
  expect(yaml().value).toBe("a: *b");
  expect(yaml().getAttribute("aria-invalid")).toBe("true");
  expect(text("#yaml-yaml-error")).toBe("Line 1, column 4: “*b” has no anchor before it.");
  expect(json().value).toBe("");

  type(json(), "{");
  expect(text("#yaml-yaml-error")).toBe("");
  expect(yaml().getAttribute("aria-invalid")).toBe("false");
  expect(json().getAttribute("aria-invalid")).toBe("true");
  expect(text("#yaml-json-error")).not.toBe("");
});

test("notes are shown at the side that was edited", () => {
  type(yaml(), "a: no # why\n");
  expect(text("#yaml-yaml-note")).toContain("JSON has no comments.");
  expect(text("#yaml-yaml-note")?.split("\n")).toHaveLength(2);
  type(json(), '{"a":1,"a":2}');
  expect(text("#yaml-yaml-note")).toBe("");
  expect(text("#yaml-json-note")).toContain("The key “a”");
});

test("the sample converts, and Clear empties both sides", () => {
  expect(button("Clear").disabled).toBe(true);
  button("Load sample").click();
  const { service, worker } = JSON.parse(json().value);
  expect(worker).toMatchObject({ image: service.image, restart: "no", ports: [] });
  expect(json().value).toContain('"account": 12345678901234567890');
  button("Clear").click();
  expect([yaml().value, json().value, text("#yaml-yaml-note")]).toEqual(["", "", ""]);
});

test("each Copy button copies its own side", () => {
  expect(button("Copy YAML").disabled).toBe(true);
  type(yaml(), "a: 1");
  button("Copy JSON").click();
  expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith('{\n  "a": 1\n}');
  button("Copy YAML").click();
  expect(navigator.clipboard.writeText).toHaveBeenLastCalledWith("a: 1");
});

test("text over the limit is not converted, on either side", () => {
  type(yaml(), "a".repeat(500_000));
  // The two quotes put the JSON over the limit.
  expect(text("#yaml-yaml-error")).toBe("The result is too large to show here.");
  for (const field of [yaml(), json()]) {
    type(field, "1".repeat(500_001));
    expect(text(`#${field.id}-error`)).toBe(
      "Too large to convert here. The limit is 500,000 characters.",
    );
    expect(field.value).toHaveLength(500_001);
  }
});
