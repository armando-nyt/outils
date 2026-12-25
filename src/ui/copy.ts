import { html } from "chico";
import { copyToClipboard } from "./clipboard.js";
import { setText, type View } from "./view.js";

const COPIED_MS = 1800;

/** Copy feedback shared by one tool's copy buttons. Calls `render` when it changes. */
export function createCopier(render: () => void) {
  let copiedKey: string | null = null;
  let error = "";
  let announcement = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let requestId = 0;

  async function copy(key: string, value: string, message: string): Promise<void> {
    const id = ++requestId;
    clearTimeout(timer);
    const result = await copyToClipboard(value);
    if (id !== requestId) return;

    copiedKey = result.ok ? key : null;
    error = result.ok ? "" : result.reason;
    announcement = result.ok ? message : result.reason;
    if (result.ok) {
      timer = setTimeout(() => {
        copiedKey = null;
        announcement = "";
        render();
      }, COPIED_MS);
    }
    render();
  }

  return {
    get error() {
      return error;
    },
    get announcement() {
      return announcement;
    },
    /** Forgets feedback and any copy in flight. The caller renders. */
    clear(): void {
      requestId += 1;
      clearTimeout(timer);
      copiedKey = null;
      error = "";
      announcement = "";
    },
    Button(options: {
      key: string;
      label: string;
      text?: string;
      value: () => string | null;
      message?: (value: string) => string;
      /** Give this when `value` is slow: it then runs only on a click. */
      isEnabled?: () => boolean;
    }): View {
      const { key, label, text = "Copy", value, message = () => `Copied ${label}` } = options;
      const isEnabled = options.isEnabled ?? (() => Boolean(value()));
      const node = html.button({
        type: "button",
        "aria-label": `Copy ${label}`,
        onclick: () => {
          const current = value();
          if (current) void copy(key, current, message(current));
        },
      });
      return {
        node,
        render() {
          const copied = copiedKey === key;
          node.className = copied ? "copy-btn is-copied" : "copy-btn";
          node.disabled = !isEnabled();
          setText(node, copied ? "Copied" : text);
        },
      };
    },
  };
}
