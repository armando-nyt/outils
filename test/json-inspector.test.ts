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

  test("switches between IPv4 CIDR and JSON Inspector via navigation links", () => {
    router = createRouter();
    mounted = dom.mount(container, App(router));

    expect(container.querySelector("h1")?.textContent).toBe("IPv4 CIDR Calculator");

    const jsonLink = container.querySelector<HTMLAnchorElement>('a[href="/json"]');
    if (!jsonLink) throw new Error("Missing JSON Inspector nav link");
    jsonLink.click();

    expect(window.location.pathname).toBe("/json");
    expect(container.querySelector("h1")?.textContent).toBe("JSON Inspector");
    expect(jsonLink.getAttribute("aria-current")).toBe("page");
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
    mounted = dom.mount(container, JsonInspector());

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
    expect(userNode?.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector('[data-path="$.user.name"]')).not.toBeNull();

    // Collapse $.user
    const userToggle = userNode?.querySelector<HTMLButtonElement>(".json-toggle");
    userToggle?.click();

    expect(userNode?.getAttribute("aria-expanded")).toBe("false");
    expect(container.querySelector('[data-path="$.user.name"]')).toBeNull();
    expect(userNode?.querySelector(".json-collapsed-summary")?.textContent).toBe("{ … 2 keys }");

    // Expand via clicking collapsed summary
    userNode?.querySelector<HTMLButtonElement>(".json-collapsed-summary")?.click();
    expect(userNode?.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector('[data-path="$.user.name"]')).not.toBeNull();

    // Collapse all via toolbar
    const collapseAllBtn = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".json-tree-toolbar .preset-btn"),
    ).find((b) => b.textContent === "Collapse all");
    collapseAllBtn?.click();

    expect(container.querySelector('[data-path="$"]')?.getAttribute("aria-expanded")).toBe("false");
  });

  test("masks primitive values for screenshots and toggles clean view", () => {
    mounted = dom.mount(container, JsonInspector());

    const textarea = container.querySelector<HTMLTextAreaElement>("#json-input");
    if (!textarea) throw new Error("Missing JSON textarea");

    setTextareaValue(textarea, JSON.stringify({ apiKey: "top-secret-value" }));

    const apiKeyNode = container.querySelector<HTMLElement>('[data-path="$.apiKey"]');
    expect(apiKeyNode?.querySelector(".json-value")?.textContent).toBe('"top-secret-value"');

    const maskBtn = Array.from(
      apiKeyNode?.querySelectorAll<HTMLButtonElement>(".json-mini-btn") ?? [],
    ).find((b) => b.textContent === "Mask");
    maskBtn?.click();

    expect(apiKeyNode?.querySelector(".json-value")?.textContent).toBe('"•••"');

    // Toggle Clean view hides input panel & toolbar
    const cleanBtn = Array.from(container.querySelectorAll<HTMLButtonElement>(".tool-btn")).find(
      (b) => b.textContent === "Clean view",
    );
    cleanBtn?.click();

    expect(container.querySelector("#json-input")).toBeNull();
    expect(container.querySelector(".json-tree-toolbar")).toBeNull();
    expect(container.querySelector('[data-path="$.apiKey"] .json-value')?.textContent).toBe(
      '"•••"',
    );
  });

  test("shows actionable validation error and hides tree on invalid JSON", () => {
    mounted = dom.mount(container, JsonInspector());

    const textarea = container.querySelector<HTMLTextAreaElement>("#json-input");
    const errorEl = container.querySelector<HTMLElement>("#json-error");
    if (!textarea || !errorEl) throw new Error("Missing textarea or error element");

    setTextareaValue(textarea, '{"broken": }');

    expect(textarea.getAttribute("aria-invalid")).toBe("true");
    expect(errorEl.textContent?.length).toBeGreaterThan(0);
    expect(container.querySelector(".json-tree-panel")).toBeNull();
  });

  test("copies node path to clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    mounted = dom.mount(container, JsonInspector());

    const textarea = container.querySelector<HTMLTextAreaElement>("#json-input");
    if (!textarea) throw new Error("Missing JSON textarea");
    setTextareaValue(textarea, JSON.stringify({ meta: { id: 7 } }));

    const idNode = container.querySelector<HTMLElement>('[data-path="$.meta.id"]');
    const pathBtn = Array.from(
      idNode?.querySelectorAll<HTMLButtonElement>(".json-mini-btn") ?? [],
    ).find((b) => b.textContent === "Path");
    pathBtn?.click();

    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("$.meta.id");
    });
  });
});
