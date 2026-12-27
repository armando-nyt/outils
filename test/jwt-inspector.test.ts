// @vitest-environment jsdom
import { replace } from "chico";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { encodeBytesToBase64Url, encodeUtf8ToBase64Url } from "../src/encoding/index.js";
import { JwtInspector } from "../src/ui/jwt-inspector.js";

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

describe("JwtInspector UI", () => {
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

  test("starts empty without error banner, loads sample on click, and clears cleanly", () => {
    replace(container, JwtInspector().node);

    const textarea = container.querySelector<HTMLTextAreaElement>("#jwt-input");
    if (!textarea) throw new Error("Missing JWT textarea");

    expect(textarea.value).toBe("");
    expect(container.querySelector("#jwt-error")).toBeNull();
    expect(container.querySelector(".jwt-status-bar")).toBeNull();
    expect(findButtonByText(container, "Clear").disabled).toBe(true);

    // Load sample
    findButtonByText(container, "Load sample").click();
    expect(textarea.value.split(".")).toHaveLength(3);
    expect(findButtonByText(container, "Clear").disabled).toBe(false);

    // Status badges
    expect(container.querySelector('[data-badge="alg"]')?.textContent).toBe("alg: HS256");
    expect(container.querySelector('[data-badge="time"]')?.textContent).toBe("Active");
    expect(container.querySelector('[data-badge="unverified"]')?.textContent).toBe(
      "Signature not verified",
    );

    const lifetime = () => container.querySelector("[data-lifetime]")?.textContent;
    expect(lifetime()).toMatch(/^Expires in \d+ minutes$/);

    // 3 color-coded segments
    expect(container.querySelector('[data-segment="header"]')?.textContent?.length).toBeGreaterThan(
      0,
    );
    expect(
      container.querySelector('[data-segment="payload"]')?.textContent?.length,
    ).toBeGreaterThan(0);
    expect(
      container.querySelector('[data-segment="signature"]')?.textContent?.length,
    ).toBeGreaterThan(0);

    // Standard claims table includes exp with UTC + Local time
    const expRow = container.querySelector<HTMLElement>('tr[data-claim="exp"]');
    expect(expRow).not.toBeNull();
    expect(expRow?.textContent).toContain("Local:");
    expect(expRow?.textContent).toContain("Z");

    // Payload JSON preserves 64-bit integer precision
    const payloadCode = container.querySelector('[data-panel="payload-json"]')?.textContent ?? "";
    expect(payloadCode).toContain("9007199254740993");

    // Signature metadata
    expect(container.querySelector(".jwt-signature-bytes")?.textContent).toBe("32 bytes");
    expect(container.querySelector('[data-field="sig-hex"]')?.textContent).toHaveLength(64);

    // Clear resets everything
    findButtonByText(container, "Clear").click();
    expect(textarea.value).toBe("");
    expect(container.querySelector(".jwt-status-bar")).toBeNull();
    expect(container.querySelector("#jwt-error")).toBeNull();
  });

  test("strips Bearer prefix, flags alg: none and empty signature, and shows time statuses", () => {
    replace(container, JwtInspector().node);

    const textarea = container.querySelector<HTMLTextAreaElement>("#jwt-input");
    if (!textarea) throw new Error("Missing JWT textarea");

    // Expired alg: none token with empty signature and Bearer prefix
    const expiredNoneToken = `Bearer ${encodeUtf8ToBase64Url('{"alg":"none","typ":"JWT"}')}.${encodeUtf8ToBase64Url('{"sub":"anon","exp":1000}')}.`;
    setTextareaValue(textarea, expiredNoneToken);

    expect(container.querySelector('[data-badge="alg"]')?.textContent).toBe("alg: none");
    expect(container.querySelector('[data-badge="time"]')?.textContent).toBe("Expired");
    expect(container.querySelector("[data-lifetime]")?.textContent).toMatch(
      /^Expired \d+ years ago$/,
    );
    expect(container.querySelector('[data-warning="alg-none"]')).not.toBeNull();
    expect(container.querySelector('[data-warning="empty-signature"]')).not.toBeNull();
    expect(container.querySelector('[data-warning="bearer-stripped"]')).not.toBeNull();
    expect(container.querySelectorAll(".jwt-warning-banner")).toHaveLength(2);

    // Future nbf -> Not yet valid
    const futureSec = Math.floor(Date.now() / 1000) + 3600;
    const nbfToken = `${encodeUtf8ToBase64Url('{"alg":"ES256"}')}.${encodeUtf8ToBase64Url(
      JSON.stringify({ nbf: futureSec, exp: futureSec + 3600 }),
    )}.${encodeBytesToBase64Url(new Uint8Array([1, 2, 3]))}`;
    setTextareaValue(textarea, nbfToken);

    expect(container.querySelector('[data-badge="time"]')?.textContent).toBe("Not yet valid");
    expect(container.querySelector("[data-lifetime]")?.textContent).toMatch(
      /^Not valid yet, starts in/,
    );
    expect(container.querySelectorAll(".jwt-warning-banner")).toHaveLength(0);
  });

  test("shows accessible alert for 5-part JWE and malformed tokens, and recovers cleanly", () => {
    replace(container, JwtInspector().node);

    const textarea = container.querySelector<HTMLTextAreaElement>("#jwt-input");
    if (!textarea) throw new Error("Missing JWT textarea");

    // 5-part JWE
    setTextareaValue(textarea, "eyJhbGciOiJSU0EtT0FFUCJ9.EK.IV.CT.TAG");
    const jweError = container.querySelector<HTMLElement>("#jwt-error");
    expect(jweError?.getAttribute("role")).toBe("alert");
    expect(jweError?.textContent).toMatch(/JWE/i);
    expect(textarea.getAttribute("aria-invalid")).toBe("true");
    expect(container.querySelector(".jwt-status-bar")).toBeNull();

    // Malformed token
    setTextareaValue(textarea, "not-a-jwt");
    expect(container.querySelector("#jwt-error")?.textContent).toMatch(/3 dot-separated segments/i);

    // Recover with valid token
    const validToken = `${encodeUtf8ToBase64Url('{"alg":"HS256"}')}.${encodeUtf8ToBase64Url('{"sub":"ok"}')}.AQID`;
    setTextareaValue(textarea, validToken);
    expect(textarea.getAttribute("aria-invalid")).toBe("false");
    expect(container.querySelector("#jwt-error")).toBeNull();
    expect(container.querySelector('[data-badge="time"]')?.textContent).toBe("No expiry");
    expect(container.querySelector("[data-lifetime]")?.textContent).toBe("No expiry set");
  });

  test("copies formatted Header JSON, Payload JSON, and Signature hex to clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    replace(container, JwtInspector().node);
    const textarea = container.querySelector<HTMLTextAreaElement>("#jwt-input");
    if (!textarea) throw new Error("Missing JWT textarea");

    const sig = new Uint8Array([0x0a, 0xbc, 0xde, 0xf0]);
    const token = `${encodeUtf8ToBase64Url('{"alg":"HS256"}')}.${encodeUtf8ToBase64Url('{"id":9007199254740993}')}.${encodeBytesToBase64Url(sig)}`;
    setTextareaValue(textarea, token);

    const copyHeaderBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Copy header JSON"]',
    );
    const copyPayloadBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Copy payload JSON"]',
    );
    const copyHexBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Copy signature hex"]',
    );

    if (!copyHeaderBtn || !copyPayloadBtn || !copyHexBtn) {
      throw new Error("Missing copy buttons");
    }

    copyHeaderBtn.click();
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith('{\n  "alg": "HS256"\n}');
      expect(copyHeaderBtn.textContent).toBe("Copied");
    });

    copyPayloadBtn.click();
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith('{\n  "id": 9007199254740993\n}');
      expect(copyPayloadBtn.textContent).toBe("Copied");
    });

    copyHexBtn.click();
    await vi.waitFor(() => {
      expect(writeText).toHaveBeenLastCalledWith("0abcdef0");
      expect(copyHexBtn.textContent).toBe("Copied");
    });
  });
});
