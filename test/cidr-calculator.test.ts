// @vitest-environment jsdom
import { dom } from "chico";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CidrCalculator } from "../src/ui/cidr-calculator.js";

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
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

  test("renders initial 192.168.1.10/24 calculation and 32-bit breakdown", () => {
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

    const networkBits = container.querySelectorAll('[data-bit-role="network"]');
    const hostBits = container.querySelectorAll('[data-bit-role="host"]');
    expect(networkBits).toHaveLength(24);
    expect(hostBits).toHaveLength(8);
  });

  test("reactively updates when pasting full CIDR notation including /31 semantics", () => {
    mounted = dom.mount(container, CidrCalculator());

    const ipInput = container.querySelector<HTMLInputElement>("#ipv4-input");
    const prefixInput = container.querySelector<HTMLInputElement>("#prefix-input");
    if (!ipInput || !prefixInput) throw new Error("Missing inputs");

    setInputValue(ipInput, "10.0.0.1/31");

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

  test("handles /32 host route via preset button", () => {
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
  });

  test("displays accessible validation errors and hides stale results on invalid input", () => {
    mounted = dom.mount(container, CidrCalculator());

    const ipInput = container.querySelector<HTMLInputElement>("#ipv4-input");
    const ipError = container.querySelector<HTMLElement>("#ipv4-error");
    if (!ipInput || !ipError) throw new Error("Missing IP input or error element");

    setInputValue(ipInput, "999.168.1.1");

    expect(ipInput.getAttribute("aria-invalid")).toBe("true");
    expect(ipError.hidden).toBe(false);
    expect(ipError.textContent).toContain("out of range");
    expect(container.querySelector(".results-panel")).toBeNull();

    setInputValue(ipInput, "10.0.0.1");
    expect(ipInput.getAttribute("aria-invalid")).toBe("false");
    expect(ipError.hidden).toBe(true);
    expect(container.querySelector(".results-panel")).not.toBeNull();
  });

  test("copies calculated value to clipboard and shows confirmation", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    mounted = dom.mount(container, CidrCalculator());

    const networkCopyBtn = container.querySelector<HTMLButtonElement>(
      '[data-field="network"] .copy-btn',
    );
    if (!networkCopyBtn) throw new Error("Missing network copy button");

    networkCopyBtn.click();

    await vi.waitFor(() => {
      expect(writeText).toHaveBeenCalledWith("192.168.1.0");
      expect(networkCopyBtn.textContent).toBe("Copied");
    });
  });
});
