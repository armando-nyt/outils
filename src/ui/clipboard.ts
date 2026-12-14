export type CopyResult = { ok: true } | { ok: false; reason: string };

function tryExecCommandCopy(text: string): boolean {
  if (typeof document === "undefined" || typeof document.execCommand !== "function") {
    return false;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.select();

  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

export async function copyToClipboard(text: string): Promise<CopyResult> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true };
    } catch {
      if (tryExecCommandCopy(text)) {
        return { ok: true };
      }
      return { ok: false, reason: "Clipboard access was denied by the browser." };
    }
  }

  if (tryExecCommandCopy(text)) {
    return { ok: true };
  }

  return {
    ok: false,
    reason: "Clipboard API is unavailable in this browser context (HTTPS or localhost required).",
  };
}
