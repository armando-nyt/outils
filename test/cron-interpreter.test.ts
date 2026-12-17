// @vitest-environment jsdom
import { dom } from "chico";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CronInterpreter } from "../src/ui/cron-interpreter.js";

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("CronInterpreter UI", () => {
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

  test("renders default 0 9 * * 1-5 schedule, 5-field breakdown, and 10 upcoming runs", () => {
    mounted = dom.mount(container, CronInterpreter());

    const input = container.querySelector<HTMLInputElement>("#cron-expression-input");
    expect(input?.value).toBe("0 9 * * 1-5");

    const description = container.querySelector(".cron-description-text");
    expect(description?.textContent).toBe("At 09:00, Monday through Friday");

    const fieldCards = container.querySelectorAll(".cron-field-card");
    expect(fieldCards).toHaveLength(5);

    const dowToken = container.querySelector('[data-cron-field="dayOfWeek"] .cron-field-token');
    expect(dowToken?.textContent).toBe("1-5");

    const runItems = container.querySelectorAll(".cron-run-item");
    expect(runItems).toHaveLength(10);

    // No POSIX OR warning when only day-of-week is restricted
    expect(container.querySelector(".semantics-note")).toBeNull();
  });

  test("preset buttons update input, active state, description, and nickname expansion", () => {
    mounted = dom.mount(container, CronInterpreter());

    const weeklyBtn = Array.from(container.querySelectorAll<HTMLButtonElement>(".preset-btn")).find(
      (btn) => btn.textContent === "@weekly",
    );
    if (!weeklyBtn) throw new Error("Missing @weekly preset button");

    weeklyBtn.click();

    const input = container.querySelector<HTMLInputElement>("#cron-expression-input");
    expect(input?.value).toBe("@weekly");
    expect(weeklyBtn.getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector(".cron-description-text")?.textContent).toBe(
      "At 00:00, on Sunday",
    );
    expect(container.querySelector(".cron-expanded-note")?.textContent).toContain("0 0 * * 0");
  });

  test("shows POSIX DOM+DOW OR semantics note when both day fields are restricted", () => {
    mounted = dom.mount(container, CronInterpreter());

    const input = container.querySelector<HTMLInputElement>("#cron-expression-input");
    if (!input) throw new Error("Missing cron input");

    setInputValue(input, "0 9 15 * 5");

    const note = container.querySelector(".semantics-note");
    expect(note).not.toBeNull();
    expect(note?.textContent).toContain("OR");
    expect(container.querySelector(".cron-description-text")?.textContent).toBe(
      "At 09:00, on day 15 of the month, or on Friday",
    );
  });

  test("handles invalid expressions with alert error and recovers cleanly when fixed", () => {
    mounted = dom.mount(container, CronInterpreter());

    const input = container.querySelector<HTMLInputElement>("#cron-expression-input");
    if (!input) throw new Error("Missing cron input");

    setInputValue(input, "0 9 * *");

    expect(input.getAttribute("aria-invalid")).toBe("true");
    const errorEl = container.querySelector("#cron-error");
    expect(errorEl?.textContent).toContain("Expected 5 fields");
    expect(container.querySelector(".cron-summary-panel")).toBeNull();

    // Recover to a valid expression
    setInputValue(input, "*/10 * * * *");

    expect(input.getAttribute("aria-invalid")).toBe("false");
    expect(errorEl?.textContent).toBe("");
    expect(container.querySelector(".cron-description-text")?.textContent).toBe("Every 10 minutes");
    expect(container.querySelectorAll(".cron-run-item")).toHaveLength(10);
  });

  test("shows empty state and disables Copy runs for impossible schedules (Feb 30)", () => {
    mounted = dom.mount(container, CronInterpreter());

    const input = container.querySelector<HTMLInputElement>("#cron-expression-input");
    if (!input) throw new Error("Missing cron input");

    setInputValue(input, "0 0 30 2 *");

    expect(container.querySelectorAll(".cron-run-item")).toHaveLength(0);
    const emptyEl = container.querySelector(".cron-runs-empty");
    expect(emptyEl?.textContent).toContain("No matching dates");

    const copyRunsBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Copy scheduled runs"]',
    );
    expect(copyRunsBtn?.disabled).toBe(true);
  });

  test("switches upcoming runs between Local and UTC timezones", () => {
    mounted = dom.mount(container, CronInterpreter());

    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".cron-tz-toggle button"),
    );
    const localBtn = buttons.find((b) => b.textContent === "Local");
    const utcBtn = buttons.find((b) => b.textContent === "UTC");
    if (!localBtn || !utcBtn) throw new Error("Missing timezone buttons");

    expect(localBtn.getAttribute("aria-pressed")).toBe("true");
    expect(utcBtn.getAttribute("aria-pressed")).toBe("false");

    utcBtn.click();

    expect(localBtn.getAttribute("aria-pressed")).toBe("false");
    expect(utcBtn.getAttribute("aria-pressed")).toBe("true");

    const firstTime = container.querySelector(".cron-run-time");
    expect(firstTime?.textContent?.endsWith(" UTC")).toBe(true);
  });

  test("copies human-readable description via clipboard API and shows Copied state", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    mounted = dom.mount(container, CronInterpreter());

    const copyBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Copy schedule description"]',
    );
    if (!copyBtn) throw new Error("Missing copy description button");

    copyBtn.click();

    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("At 09:00, Monday through Friday");
      expect(copyBtn.textContent).toBe("Copied");
    });
  });
});
