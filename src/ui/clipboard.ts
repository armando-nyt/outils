export type CopyResult = { ok: true } | { ok: false; reason: string };

export async function copyToClipboard(text: string): Promise<CopyResult> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true };
    } catch {
      return { ok: false, reason: "Clipboard access was denied by the browser." };
    }
  }

  return {
    ok: false,
    reason: "Clipboard API is unavailable in this browser context (HTTPS or localhost required).",
  };
}
