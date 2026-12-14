// @vitest-environment jsdom
import { dom } from "chico";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CidrCalculator } from "../src/ui/cidr-calculator.js";

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function dispatchPaste(input: HTMLInputElement, text: string): Event {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      getData: (type: string) => (type === "text" ? text : ""),
    },
  });
  input.dispatchEvent(event);
  return event;
}

function getFieldValue(root: ParentNode, field: string): string {
  const el = root.querySelector(`[data-field="${field}"] .result-value`);
  if (!el) throw new Error(`Missing result field "${field}"`);
  return el.textContent ?? "";
}

describe("CidrCalculator UI", () => {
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

  test("renders initial 192.168.1.10/24 calculation, valid <dl> structure, and 32-bit breakdown", () => {
    mounted = dom.mount(container, CidrCalculator());

    expect(getFieldValue(container, "cidr")).toBe("192.168.1.0/24");
    expect(getFieldValue(container, "network")).toBe("192.168.1.0");
    expect(getFieldValue(container, "subnet-mask")).toBe("255.255.255.0");
    expect(getFieldValue(container, "wildcard-mask")).toBe("0.0.0.255");
    expect(getFieldValue(container, "broadcast")).toBe("192.168.1.255");
    expect(getFieldValue(container, "first-usable")).toBe("192.168.1.1");
    expect(getFieldValue(container, "last-usable")).toBe("192.168.1.254");
    expect(getFieldValue(container, "total-addresses")).toBe("256");
    expect(getFieldValue(container, "usable-hosts")).toBe("254");

    // Every <div class="result-row"> inside <dl> directly contains only <dt> and <dd>
    const rows = container.querySelectorAll("dl.results-list > div.result-row");
    expect(rows.length).toBe(9);
    for (const row of rows) {
      expect(Array.from(row.children).map((el) => el.tagName)).toEqual(["DT", "DD"]);
    }

    const networkBits = container.querySelectorAll('[data-bit-role="network"]');
    const hostBits = container.querySelectorAll('[data-bit-role="host"]');
    expect(networkBits).toHaveLength(24);
    expect(hostBits).toHaveLength(8);
  });

  test("splits pasted full CIDR notation cleanly and renders /31 semantics", () => {
    mounted = dom.mount(container, CidrCalculator());

    const ipInput = container.querySelector<HTMLInputElement>("#ipv4-input");
    const prefixInput = container.querySelector<HTMLInputElement>("#prefix-input");
    if (!ipInput || !prefixInput) throw new Error("Missing inputs");

    const pasteEvent = dispatchPaste(ipInput, "10.0.0.1 / 31");
    expect(pasteEvent.defaultPrevented).toBe(true);

    expect(ipInput.value).toBe("10.0.0.1");
    expect(prefixInput.value).toBe("31");
    expect(getFieldValue(container, "network")).toBe("10.0.0.0");
    expect(getFieldValue(container, "broadcast")).toBe("Not applicable");
    expect(getFieldValue(container, "first-usable")).toBe("10.0.0.0");
    expect(getFieldValue(container, "last-usable")).toBe("10.0.0.1");
    expect(getFieldValue(container, "usable-hosts")).toBe("2");

    const broadcastCopyBtn = container.querySelector<HTMLButtonElement>(
      '[data-field="broadcast"] .copy-btn',
    );
    expect(broadcastCopyBtn?.disabled).toBe(true);

    const note = container.querySelector(".semantics-note");
    expect(note?.textContent).toContain("RFC 3021");

    expect(container.querySelectorAll('[data-bit-role="network"]')).toHaveLength(31);
    expect(container.querySelectorAll('[data-bit-role="host"]')).toHaveLength(1);
  });

  test("does not prematurely rewrite IPv4 input when typing a slash", () => {
    mounted = dom.mount(container, CidrCalculator());

    const ipInput = container.querySelector<HTMLInputElement>("#ipv4-input");
    const prefixInput = container.querySelector<HTMLInputElement>("#prefix-input");
    if (!ipInput || !prefixInput) throw new Error("Missing inputs");

    setInputValue(ipInput, "10.0.0.1/2");
    expect(ipInput.value).toBe("10.0.0.1/2");
    expect(prefixInput.value).toBe("24");
  });

  test("handles /32 host route via preset button without trailing bit boundary", () => {
    mounted = dom.mount(container, CidrCalculator());

    const preset32 = Array.from(container.querySelectorAll<HTMLButtonElement>(".preset-btn")).find(
      (btn) => btn.textContent === "/32",
    );
    if (!preset32) throw new Error("Missing /32 preset button");

    preset32.click();

    expect(getFieldValue(container, "subnet-mask")).toBe("255.255.255.255");
    expect(getFieldValue(container, "broadcast")).toBe("Not applicable");
    expect(getFieldValue(container, "first-usable")).toBe("192.168.1.10");
    expect(getFieldValue(container, "last-usable")).toBe("192.168.1.10");
    expect(getFieldValue(container, "total-addresses")).toBe("1");
    expect(getFieldValue(container, "usable-hosts")).toBe("1");
    expect(container.querySelector(".semantics-note")?.textContent).toContain("/32 host route");
    expect(container.querySelectorAll(".bit-cell.is-boundary")).toHaveLength(0);
  });

  test("retains last valid prefix on slider when prefix input is temporarily cleared", () => {
    mounted = dom.mount(container, CidrCalculator());

    const prefixInput = container.querySelector<HTMLInputElement>("#prefix-input");
    const slider = container.querySelector<HTMLInputElement>("#prefix-slider");
    const prefixError = container.querySelector<HTMLElement>("#prefix-error");
    if (!prefixInput || !slider || !prefixError) throw new Error("Missing prefix controls");

    setInputValue(prefixInput, "8");
    expect(slider.value).toBe("8");
    expect(slider.getAttribute("aria-valuetext")).toBe("/8");

    setInputValue(prefixInput, "");
    expect(slider.value).toBe("8");
    expect(prefixInput.getAttribute("aria-invalid")).toBe("true");
    expect(prefixError.textContent).toContain("prefix length");

    setInputValue(slider, "0");
    expect(prefixInput.value).toBe("0");
    expect(getFieldValue(container, "total-addresses")).toBe("4,294,967,296");
  });

  test("displays accessible validation errors and hides stale results on invalid input", () => {
    mounted = dom.mount(container, CidrCalculator());

    const ipInput = container.querySelector<HTMLInputElement>("#ipv4-input");
    const ipError = container.querySelector<HTMLElement>("#ipv4-error");
    if (!ipInput || !ipError) throw new Error("Missing IP input or error element");

    setInputValue(ipInput, "999.168.1.1");

    expect(ipInput.getAttribute("aria-invalid")).toBe("true");
    expect(ipError.textContent).toContain("out of range");
    expect(container.querySelector(".results-panel")).toBeNull();

    setInputValue(ipInput, "10.0.0.1");
    expect(ipInput.getAttribute("aria-invalid")).toBe("false");
    expect(ipError.textContent).toBe("");
    expect(container.querySelector(".results-panel")).not.toBeNull();
  });

  test("copies calculated value, clears stale Copied label on input change, and shows visible error on failure", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    mounted = dom.mount(container, CidrCalculator());

    const networkCopyBtn = container.querySelector<HTMLButtonElement>(
      '[data-field="network"] .copy-btn',
    );
    const ipInput = container.querySelector<HTMLInputElement>("#ipv4-input");
    if (!networkCopyBtn || !ipInput) throw new Error("Missing controls");

    networkCopyBtn.click();

    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("192.168.1.0");
      expect(networkCopyBtn.textContent).toBe("Copied");
    });

    // Changing input immediately clears stale Copied state
    setInputValue(ipInput, "10.0.0.1");
    expect(networkCopyBtn.textContent).toBe("Copy");

    // Simulate unavailable clipboard and failed execCommand
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    document.execCommand = vi.fn().mockReturnValue(false);

    networkCopyBtn.click();

    await vi.waitFor(() => {
      const errorNote = container.querySelector(".copy-error-note");
      expect(errorNote?.textContent).toContain("Clipboard API is unavailable");
    });
  });
});
