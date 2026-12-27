import { html, onCleanup, replace } from "chico";
import { focusMainField, type View } from "./view.js";

/** A view whose code is fetched when it is first shown, to keep it out of every other page. */
export function LazyView(load: () => Promise<() => View>): View {
  let view: View | null = null;
  let isGone = false;
  const focusedBefore = document.activeElement;
  const node = html.div(html.p({ className: "tool-view lazy-status", role: "status" }, "Loading…"));
  onCleanup(node, () => {
    isGone = true;
  });

  async function show(): Promise<void> {
    let create: () => View;
    try {
      create = await load();
    } catch {
      if (!isGone) replace(node, LoadError());
      return;
    }
    if (isGone) return;
    view = create();
    replace(node, view.node);
    // Opening a tool puts the cursor in its field, unless the user has moved on since.
    if (document.activeElement === focusedBefore) focusMainField(node);
  }

  void show();
  return { node, render: () => view?.render() };
}

/** Browsers can remember a failed import, so only loading the page again is sure to help. */
function LoadError(): HTMLElement {
  return html.div(
    { className: "tool-view lazy-error", role: "alert" },
    html.p(
      "This tool could not be loaded. The connection may be down, or outils was updated while this page was open.",
    ),
    html.button(
      { type: "button", className: "tool-btn", onclick: () => window.location.reload() },
      "Reload the page",
    ),
  );
}
