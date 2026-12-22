// @vitest-environment jsdom
import { replace } from "chico";
import { checkLeaks } from "chico/test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { JsonInspector } from "../src/ui/json-inspector.js";

let host: HTMLDivElement;
let view: ReturnType<typeof JsonInspector>;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
});

afterEach(() => {
  replace(host);
  host.remove();
  vi.useRealTimers();
});

function mount(): void {
  view = JsonInspector();
  replace(host, view.node);
}

function type(text: string): void {
  const textarea = host.querySelector<HTMLTextAreaElement>("#json-input");
  if (!textarea) throw new Error("Missing textarea");
  textarea.value = text;
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

function click(label: string, within: ParentNode = host): void {
  const button = [...within.querySelectorAll("button")].find((el) => el.textContent === label);
  if (!button) throw new Error(`Missing button "${label}"`);
  button.click();
}

function row(path: string): HTMLElement {
  const found = host.querySelector<HTMLElement>(`[data-path="${path}"]`);
  if (!found) throw new Error(`Missing row ${path}`);
  return found;
}

/** Calling render() again must change nothing: same markup, same nodes, same live values. */
function expectSettled(): void {
  const markup = host.innerHTML;
  const buttons = [...host.querySelectorAll("button, textarea")];
  const value = host.querySelector("textarea")?.value;
  view.render();
  expect(host.innerHTML).toBe(markup);
  expect([...host.querySelectorAll("button, textarea")]).toEqual(buttons);
  expect([...host.querySelectorAll("button, textarea")].every((el, i) => el === buttons[i])).toBe(
    true,
  );
  expect(host.querySelector("textarea")?.value).toBe(value);
}

const actions: Record<string, () => void | Promise<void>> = {
  "initial render": () => {},
  edit: () => type('{"a":{"b":1},"c":[true,null]}'),
  "invalid edit": () => type('{"a":'),
  "recover from invalid": () => {
    type("{");
    type('{"a":1}');
  },
  "collapse one": () => row("$.network").querySelector<HTMLElement>(".json-toggle")?.click(),
  "expand from summary": () => {
    row("$.network").querySelector<HTMLElement>(".json-toggle")?.click();
    row("$.network").querySelector<HTMLElement>(".json-collapsed-summary")?.click();
  },
  "collapse all": () => click("Collapse all"),
  "expand all": () => {
    click("Collapse all");
    click("Expand all");
  },
  "depth 1": () => click("Depth 1"),
  "depth 2": () => click("Depth 2"),
  mask: () => click("Mask", row("$.service")),
  "unmask all": () => {
    click("Mask", row("$.service"));
    click("Unmask all");
  },
  "clean view": () => click("Clean view"),
  "exit clean view": () => {
    click("Clean view");
    click("Exit clean view");
  },
  "format 2": () => click("Format (2)"),
  "format 4": () => click("Format (4)"),
  minify: () => click("Minify"),
  sample: () => click("Sample"),
  clear: () => click("Clear"),
  copy: async () => {
    click("Copy", row("$.service"));
    await vi.waitFor(() => expect(host.querySelector(".json-status-pill")).not.toBeNull());
  },
  "failed copy": async () => {
    vi.mocked(navigator.clipboard.writeText).mockRejectedValue(new Error("denied"));
    click("Copy", row("$.service"));
    await vi.waitFor(() => expect(host.querySelector(".copy-error-note")).not.toBeNull());
  },
};

describe("JsonInspector render()", () => {
  test.each(Object.entries(actions))("changes nothing when repeated after: %s", async (_, act) => {
    mount();
    await act();
    expectSettled();
  });

  test.each(Object.entries(actions))("leaks nothing after: %s", async (_, act) => {
    const leaks = checkLeaks();
    mount();
    try {
      await act();
      replace(host);
    } finally {
      leaks.assertClean();
    }
  });
});

describe("JsonInspector port", () => {
  test("shows both entries when JSON repeats a key", () => {
    mount();
    type('{"a":1,"a":{"b":2}}');
    expect(host.querySelectorAll('[data-path="$.a"]')).toHaveLength(2);
    click("Collapse all");
    click("Expand all");
    expect(host.querySelectorAll('[data-path="$.a"]')).toHaveLength(2);
    expectSettled();
  });

  test("collapsing one branch leaves every other row in place", () => {
    mount();
    const before = [...host.querySelectorAll("[data-path]")];
    row("$.network").querySelector<HTMLElement>(".json-toggle")?.click();
    const after = [...host.querySelectorAll("[data-path]")];
    expect(after).toEqual(
      before.filter((el) => !el.getAttribute("data-path")?.startsWith("$.network.")),
    );
  });

  test("keeps the caret node and rows' state across typing and clean view", () => {
    mount();
    click("Mask", row("$.service"));
    row("$.network").querySelector<HTMLElement>(".json-toggle")?.click();
    const textarea = host.querySelector("textarea");
    type('{"service":"x","network":{"cidr":"y"}}');
    expect(host.querySelector("textarea")).toBe(textarea);
    click("Clean view");
    click("Exit clean view");
    expect(row("$.service").querySelector(".json-value")?.textContent).toBe('"•••"');
    expect(row("$.network").querySelector(".json-toggle")?.getAttribute("aria-expanded")).toBe(
      "false",
    );
    expect(host.querySelector("textarea")?.value).toBe('{"service":"x","network":{"cidr":"y"}}');
  });

  test("clears the copied message after its delay", async () => {
    vi.useFakeTimers();
    mount();
    click("Copy", row("$.service"));
    await vi.advanceTimersByTimeAsync(0);
    expect(host.querySelector(".json-status-pill")?.textContent).toBe("Copied value");
    await vi.advanceTimersByTimeAsync(1800);
    expect(host.querySelector(".json-status-pill")).toBeNull();
    expectSettled();
  });

  test("copy messages come and go without visiting the tree", async () => {
    vi.useFakeTimers();
    mount();
    const treeWrites = vi.spyOn(Element.prototype, "setAttribute");
    click("Path", row("$.service"));
    await vi.advanceTimersByTimeAsync(0);
    expect(host.querySelector(".json-status-pill")?.textContent).toBe("Copied path $.service");
    expect(host.querySelector("[role=status]")?.textContent).toBe("Copied path $.service");
    await vi.advanceTimersByTimeAsync(1800);
    expect(host.querySelector(".json-status-pill")).toBeNull();

    vi.mocked(navigator.clipboard.writeText).mockRejectedValue(new Error("denied"));
    click("Path", row("$.service"));
    await vi.advanceTimersByTimeAsync(0);
    expect(host.querySelector(".copy-error-note")?.textContent).toContain("denied");

    const treePaths = treeWrites.mock.contexts.filter((el) =>
      (el as Element).closest(".json-tree"),
    );
    treeWrites.mockRestore();
    expect(treePaths).toHaveLength(0);
    expectSettled();
  });

  test("a copy that finishes after unmount starts no timer", async () => {
    const leaks = checkLeaks();
    mount();
    click("Copy", row("$.service"));
    replace(host);
    await Promise.resolve();
    await Promise.resolve();
    leaks.assertClean();
  });
});
