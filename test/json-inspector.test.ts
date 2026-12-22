// @vitest-environment jsdom
import { dom } from "chico";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../src/ui/app.js";
import { JsonInspector } from "../src/ui/json-inspector.js";
import { createRouter, resolveToolFromPath } from "../src/ui/router.js";

function setTextareaValue(el: HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function findButtonByText(root: ParentNode, label: string): HTMLButtonElement {
  const button = Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find(
    (el) => el.textContent === label,
  );
  if (!button) throw new Error(`Missing button "${label}"`);
  return button;
}

describe("Router and multi-utility navigation", () => {
  let container: HTMLDivElement;
  let mounted: Node | Node[] | null = null;
  let router: ReturnType<typeof createRouter> | null = null;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
    window.history.replaceState(null, "", "/");
  });

  afterEach(() => {
    if (mounted) {
      dom.unmount(mounted);
      mounted = null;
    }
    router?.destroy();
    router = null;
    container.remove();
    vi.restoreAllMocks();
  });

  test("resolves /cidr, /json, and defaults cleanly", () => {
    expect(resolveToolFromPath("/")).toBe("cidr");
    expect(resolveToolFromPath("/cidr")).toBe("cidr");
    expect(resolveToolFromPath("/cidr/")).toBe("cidr");
    expect(resolveToolFromPath("/json")).toBe("json");
    expect(resolveToolFromPath("/json/")).toBe("json");
    expect(resolveToolFromPath("/unknown")).toBe("cidr");
  });

  test("switches tools via links, handles popstate, and preserves modifier-key clicks", () => {
    router = createRouter();
    mounted = dom.mount(container, App(router));

    expect(container.querySelector("h1")?.textContent).toBe("IPv4 CIDR Calculator");

    const jsonLink = container.querySelector<HTMLAnchorElement>('a[href="/json"]');
    if (!jsonLink) throw new Error("Missing JSON Inspector nav link");

    // Modifier-key click should not intercept navigation
    let interceptedByApp = false;
    const stopJsdomNavigation = (event: Event) => {
      interceptedByApp = event.defaultPrevented;
      event.preventDefault();
    };
    container.addEventListener("click", stopJsdomNavigation);
    const cmdClick = new MouseEvent("click", { bubbles: true, cancelable: true, metaKey: true });
    jsonLink.dispatchEvent(cmdClick);
    container.removeEventListener("click", stopJsdomNavigation);
    expect(interceptedByApp).toBe(false);
    expect(window.location.pathname).toBe("/");

    // Normal click navigates
    jsonLink.click();
    expect(window.location.pathname).toBe("/json");
    expect(container.querySelector("h1")?.textContent).toBe("JSON Inspector");
    expect(jsonLink.getAttribute("aria-current")).toBe("page");

    // Browser back/forward via popstate
    window.history.replaceState(null, "", "/cidr");
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(container.querySelector("h1")?.textContent).toBe("IPv4 CIDR Calculator");
  });
});

describe("JsonInspector UI", () => {
  let container: HTMLDivElement;
  let mounted: Node | Node[] | null = null;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
  });

  afterEach(() => {
    if (mounted) {
      dom.unmount(mounted);
      mounted = null;
    }
    container.remove();
    vi.restoreAllMocks();
  });

  test("renders tree, collapses and expands individual branches, and supports depth controls", () => {
    mounted = dom.mount(container, JsonInspector().node);

    const textarea = container.querySelector<HTMLTextAreaElement>("#json-input");
    if (!textarea) throw new Error("Missing JSON textarea");

    setTextareaValue(
      textarea,
      JSON.stringify({
        user: { name: "Ada", token: "secret-123" },
        roles: ["admin", "ops"],
      }),
    );

    const userNode = container.querySelector<HTMLElement>('[data-path="$.user"]');
    const userToggle = userNode?.querySelector<HTMLButtonElement>(".json-toggle");
    expect(userToggle?.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector('[data-path="$.user.name"]')).not.toBeNull();

    // Collapse $.user
    userToggle?.click();
    expect(userToggle?.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector('[data-path="$.user.name"]')).toBeNull();
    expect(userNode?.querySelector(".json-collapsed-summary")?.textContent).toBe("{ … 2 keys }");

    // Expand via clicking collapsed summary
    userNode?.querySelector<HTMLButtonElement>(".json-collapsed-summary")?.click();
    expect(userToggle?.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector('[data-path="$.user.name"]')).not.toBeNull();

    // Collapse all via toolbar
    findButtonByText(container, "Collapse all").click();
    expect(
      container.querySelector('[data-path="$"] .json-toggle')?.getAttribute("aria-expanded"),
    ).toBe("false");
  });

  test("masks values, prunes stale masks on edit, and keeps textarea working after exiting Clean view", () => {
    mounted = dom.mount(container, JsonInspector().node);

    const textarea = container.querySelector<HTMLTextAreaElement>("#json-input");
    if (!textarea) throw new Error("Missing JSON textarea");

    setTextareaValue(textarea, JSON.stringify({ apiKey: "top-secret-value" }));

    const apiKeyNode = container.querySelector<HTMLElement>('[data-path="$.apiKey"]');
    expect(apiKeyNode?.querySelector(".json-value")?.textContent).toBe('"top-secret-value"');

    findButtonByText(apiKeyNode as ParentNode, "Mask").click();
    expect(apiKeyNode?.querySelector(".json-value")?.textContent).toBe('"•••"');
    expect(findButtonByText(container, "Unmask all")).toBeTruthy();

    // Enter Clean view -> hides input & toolbar while keeping masked tree
    findButtonByText(container, "Clean view").click();
    expect(container.querySelector("#json-input")).toBeNull();
    expect(container.querySelector(".json-tree-toolbar")).toBeNull();
    expect(container.querySelector('[data-path="$.apiKey"] .json-value')?.textContent).toBe(
      '"•••"',
    );

    // Exit Clean view -> textarea is live again and responds to edits
    findButtonByText(container, "Exit clean view").click();
    const restoredTextarea = container.querySelector<HTMLTextAreaElement>("#json-input");
    if (!restoredTextarea) throw new Error("Missing restored JSON textarea");

    setTextareaValue(restoredTextarea, JSON.stringify({ otherKey: "visible" }));
    expect(container.querySelector('[data-path="$.otherKey"] .json-value')?.textContent).toBe(
      '"visible"',
    );
    // Stale mask on $.apiKey was pruned so "Unmask all" is gone
    const unmaskBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Unmask all",
    );
    expect(unmaskBtn).toBeUndefined();
  });

  test("formats, minifies, clears, and recovers cleanly from invalid JSON", () => {
    mounted = dom.mount(container, JsonInspector().node);

    const textarea = container.querySelector<HTMLTextAreaElement>("#json-input");
    const errorEl = container.querySelector<HTMLElement>("#json-error");
    if (!textarea || !errorEl) throw new Error("Missing textarea or error element");

    setTextareaValue(textarea, '{"a":1,"b":[2,3]}');
    findButtonByText(container, "Format (2)").click();
    expect(textarea.value).toBe('{\n  "a": 1,\n  "b": [\n    2,\n    3\n  ]\n}');

    findButtonByText(container, "Minify").click();
    expect(textarea.value).toBe('{"a":1,"b":[2,3]}');

    // Invalid JSON hides tree and shows error
    setTextareaValue(textarea, '{"broken": }');
    expect(textarea.getAttribute("aria-invalid")).toBe("true");
    expect(errorEl.textContent?.length).toBeGreaterThan(0);
    expect(container.querySelector(".json-tree-panel")).toBeNull();

    // Recovering to valid JSON remounts tree cleanly
    setTextareaValue(textarea, '{"ok": true}');
    expect(textarea.getAttribute("aria-invalid")).toBe("false");
    expect(errorEl.textContent).toBe("");
    expect(container.querySelector('[data-path="$.ok"] .json-value')?.textContent).toBe("true");

    // Clear resets input
    findButtonByText(container, "Clear").click();
    expect(textarea.value).toBe("");
  });

  test("preserves exact precision for 64-bit integers across Format, Minify, tree display, and Copy", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    mounted = dom.mount(container, JsonInspector().node);

    const textarea = container.querySelector<HTMLTextAreaElement>("#json-input");
    if (!textarea) throw new Error("Missing JSON textarea");

    // Literal JSON text with integer > Number.MAX_SAFE_INTEGER (9007199254740991)
    const rawLiteral = '{"id":9007199254740993}';
    setTextareaValue(textarea, rawLiteral);

    // Tree displays original digits, not rounded 9007199254740992
    const idNode = container.querySelector<HTMLElement>('[data-path="$.id"]');
    expect(idNode?.querySelector(".json-value")?.textContent).toBe("9007199254740993");

    // Format preserves original digits
    findButtonByText(container, "Format (2)").click();
    expect(textarea.value).toBe('{\n  "id": 9007199254740993\n}');

    // Minify preserves original digits
    findButtonByText(container, "Minify").click();
    expect(textarea.value).toBe('{"id":9007199254740993}');

    // Copy formatted preserves original digits
    findButtonByText(container, "Copy formatted").click();
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith('{\n  "id": 9007199254740993\n}');
    });

    // Copy minified preserves original digits
    findButtonByText(container, "Copy minified").click();
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith('{"id":9007199254740993}');
    });

    // Copy single numeric node value preserves original digits
    const updatedIdNode = container.querySelector<HTMLElement>('[data-path="$.id"]');
    findButtonByText(updatedIdNode as ParentNode, "Copy").click();
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith("9007199254740993");
    });
  });

  test("copies node path to clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    mounted = dom.mount(container, JsonInspector().node);

    const textarea = container.querySelector<HTMLTextAreaElement>("#json-input");
    if (!textarea) throw new Error("Missing JSON textarea");
    setTextareaValue(textarea, JSON.stringify({ meta: { id: 7 } }));

    const idNode = container.querySelector<HTMLElement>('[data-path="$.meta.id"]');
    findButtonByText(idNode as ParentNode, "Path").click();

    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("$.meta.id");
    });
  });
});
