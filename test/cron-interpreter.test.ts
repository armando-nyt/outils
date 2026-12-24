// @vitest-environment jsdom
import { replace } from "chico";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CronInterpreter } from "../src/ui/cron-interpreter.js";

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("CronInterpreter UI", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.append(container);
  });

  afterEach(() => {
    replace(container);
    container.remove();
    vi.restoreAllMocks();
  });

  test("renders default 0 9 * * 1-5 schedule, 5-field breakdown, and 10 upcoming runs", () => {
    replace(container, CronInterpreter().node);

    const input = container.querySelector<HTMLInputElement>("#cron-expression-input");
    expect(input?.value).toBe("0 9 * * 1-5");

    const description = container.querySelector(".cron-description-text");
    expect(description?.textContent).toBe("At 09:00, Monday through Friday");

    const fieldCards = container.querySelectorAll(".cron-field-card");
    expect(fieldCards).toHaveLength(5);

    expect(container.querySelector<HTMLInputElement>("#cron-field-dayOfWeek")?.value).toBe("1-5");

    const runItems = container.querySelectorAll(".cron-run-item");
    expect(runItems).toHaveLength(10);

    // No POSIX OR warning when only day-of-week is restricted
    expect(container.querySelector(".semantics-note")).toBeNull();
  });

  test("preset buttons update input, active state, description, and nickname expansion", () => {
    replace(container, CronInterpreter().node);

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

  describe("field editor", () => {
    const NAMES = ["minute", "hour", "dayOfMonth", "month", "dayOfWeek"];

    function field(name: string): HTMLInputElement {
      const input = container.querySelector<HTMLInputElement>(`#cron-field-${name}`);
      if (!input) throw new Error(`Missing field ${name}`);
      return input;
    }
    const values = () => NAMES.map((name) => field(name).value);
    const expression = () =>
      container.querySelector<HTMLInputElement>("#cron-expression-input")?.value;
    const description = () => container.querySelector(".cron-description-text")?.textContent;

    function paste(input: HTMLInputElement, text: string): Event {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
      input.dispatchEvent(event);
      return event;
    }

    beforeEach(() => replace(container, CronInterpreter().node));

    test("editing a field rewrites the expression, and the other way round", () => {
      setInputValue(field("hour"), "18");
      expect(expression()).toBe("0 18 * * 1-5");
      expect(description()).toBe("At 18:00, Monday through Friday");

      setInputValue(
        container.querySelector("#cron-expression-input") as HTMLInputElement,
        "*/5 2 1 * *",
      );
      expect(values()).toEqual(["*/5", "2", "1", "*", "*"]);
    });

    test("an emptied field means any value, and shows it once focus leaves", () => {
      field("hour").focus();
      setInputValue(field("hour"), "");
      expect(field("hour").value).toBe("");
      expect(expression()).toBe("0 * * * 1-5");
      field("hour").blur();
      expect(field("hour").value).toBe("*");
    });

    test("a field left empty looks like any value even while another field is wrong", () => {
      setInputValue(field("hour"), "99");
      field("minute").focus();
      setInputValue(field("minute"), "");
      field("minute").blur();
      expect(field("minute").value).toBe("*");
      expect(field("minute").closest(".cron-field-card")?.classList).toContain("is-wildcard");
      expect(field("hour").value).toBe("99");
    });

    test("a space moves to the next field", () => {
      field("minute").focus();
      setInputValue(field("minute"), "30 ");
      expect(document.activeElement).toBe(field("hour"));
      expect(expression()).toBe("30 9 * * 1-5");

      setInputValue(field("hour"), " ");
      expect(document.activeElement).toBe(field("dayOfMonth"));
      expect(expression()).toBe("30 9 * * 1-5");
      expect(field("hour").value).toBe("9");
    });

    test("pasting a whole expression or nickname into a field fills them all", () => {
      expect(paste(field("minute"), " 15 2 * * 0\n").defaultPrevented).toBe(true);
      expect(values()).toEqual(["15", "2", "*", "*", "0"]);
      paste(field("hour"), "@monthly");
      expect(expression()).toBe("@monthly");
      expect(values()).toEqual(["0", "0", "1", "*", "*"]);
      expect(paste(field("hour"), "7").defaultPrevented).toBe(false);
    });

    test("editing a field of a nickname spells the nickname out", () => {
      paste(field("minute"), "@daily");
      setInputValue(field("hour"), "6");
      expect(expression()).toBe("0 6 * * *");
    });

    test("only the field that is wrong is marked, and it keeps what was typed", () => {
      setInputValue(field("minute"), "99");
      expect(values()).toEqual(["99", "9", "*", "*", "1-5"]);
      expect(NAMES.map((name) => field(name).getAttribute("aria-invalid"))).toEqual([
        "true",
        "false",
        "false",
        "false",
        "false",
      ]);
      expect(container.querySelector("#cron-error")?.textContent).toContain("out of range");
      setInputValue(field("minute"), "9");
      expect(description()).toBe("At 09:09, Monday through Friday");
    });
  });

  test("shows POSIX DOM+DOW OR semantics note when both day fields are restricted", () => {
    replace(container, CronInterpreter().node);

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
    replace(container, CronInterpreter().node);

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
    replace(container, CronInterpreter().node);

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
    replace(container, CronInterpreter().node);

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

    replace(container, CronInterpreter().node);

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
