import type { Readable, Signal } from "chico";
import { computed, dom, html, signal, Text, When } from "chico";
import {
  collectAllPaths,
  collectCollapsiblePaths,
  formatJsonText,
  formatPrimitiveValue,
  type JsonTreeNode,
  minifyJsonText,
  parseJson,
  serializeNodeForCopy,
  summarizeContainer,
} from "../json/index.js";
import { copyToClipboard } from "./clipboard.js";

const SAMPLE_JSON = JSON.stringify(
  {
    service: "outils",
    version: "0.1.0",
    environment: "self-hosted",
    network: {
      cidr: "192.168.1.0/24",
      gateway: "192.168.1.1",
      dns: ["1.1.1.1", "9.9.9.9"],
    },
    headers: {
      "content-security-policy": "default-src 'none'; connect-src 'none'",
      "x-content-type-options": "nosniff",
    },
    features: {
      localOnly: true,
      telemetry: false,
      database: null,
    },
    checks: [
      { endpoint: "/healthz", status: 200 },
      { endpoint: "/version.json", status: 200 },
    ],
  },
  null,
  2,
);

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function togglePath(target: Signal<ReadonlySet<string>>, path: string): void {
  const next = new Set(target.get());
  if (next.has(path)) {
    next.delete(path);
  } else {
    next.add(path);
  }
  target.set(next);
}

function prunePathSet(target: Signal<ReadonlySet<string>>, validPaths: ReadonlySet<string>): void {
  const current = target.get();
  if (current.size === 0) return;

  let changed = false;
  const next = new Set<string>();
  for (const path of current) {
    if (validPaths.has(path)) {
      next.add(path);
    } else {
      changed = true;
    }
  }
  if (changed) {
    target.set(next);
  }
}

export function JsonInspector(): HTMLElement {
  const rawInput = signal(SAMPLE_JSON);
  const collapsedPaths = signal<ReadonlySet<string>>(new Set());
  const maskedPaths = signal<ReadonlySet<string>>(new Set());
  const cleanView = signal(false);
  const statusMessage = signal("");
  const copyError = signal("");
  let statusTimer: ReturnType<typeof setTimeout> | null = null;
  let copyRequestId = 0;
  let textareaEl: HTMLTextAreaElement | null = null;

  function showStatus(message: string): void {
    if (statusTimer !== null) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    copyError.set("");
    statusMessage.set(message);
    statusTimer = setTimeout(() => {
      statusMessage.set("");
      statusTimer = null;
    }, 1800);
  }

  function clearStatus(): void {
    copyRequestId += 1;
    if (statusTimer !== null) {
      clearTimeout(statusTimer);
      statusTimer = null;
    }
    statusMessage.set("");
    copyError.set("");
  }

  async function copyText(label: string, text: string): Promise<void> {
    const requestId = ++copyRequestId;
    const result = await copyToClipboard(text);
    if (requestId !== copyRequestId) return;

    if (result.ok) {
      showStatus(`Copied ${label}`);
    } else {
      statusMessage.set("");
      copyError.set(result.reason);
    }
  }

  const parsed = computed(() => parseJson(rawInput.get()));
  const hasValidJson = computed(() => parsed.get().ok);
  const isInvalidJson = computed(() => !hasValidJson.get());
  const showControls = computed(() => !cleanView.get());
  const hasMaskedValues = computed(() => maskedPaths.get().size > 0);
  const hasCopyError = computed(() => copyError.get().length > 0);
  const hasStatusMessage = computed(() => statusMessage.get().length > 0);

  const errorMessage = computed(() => {
    const result = parsed.get();
    return result.ok ? "" : result.error.message;
  });

  const statsLabel = computed(() => {
    const result = parsed.get();
    if (!result.ok) return "";
    const { totalNodes, maxDepth, byteLength } = result.stats;
    const nodeWord = totalNodes === 1 ? "node" : "nodes";
    return `${totalNodes.toLocaleString("en-US")} ${nodeWord} · depth ${maxDepth} · ${formatByteSize(byteLength)}`;
  });

  function setCollapsedMinDepth(minDepth: number | null): void {
    const result = parsed.get();
    if (!result.ok) return;
    if (minDepth === null) {
      collapsedPaths.set(new Set());
      return;
    }
    collapsedPaths.set(new Set(collectCollapsiblePaths(result.tree, minDepth)));
  }

  function renderNodeActions(node: JsonTreeNode, isMasked?: Readable<boolean>): HTMLElement {
    return html.span(
      { className: "json-node-actions" },
      html.button(
        {
          type: "button",
          className: "json-mini-btn",
          title: `Copy path (${node.path})`,
          "aria-label": `Copy path ${node.path}`,
          onclick: (event: Event) => {
            event.stopPropagation();
            void copyText(`path ${node.path}`, node.path);
          },
        },
        "Path",
      ),
      html.button(
        {
          type: "button",
          className: "json-mini-btn",
          title: "Copy JSON value",
          "aria-label": `Copy value at ${node.path}`,
          onclick: (event: Event) => {
            event.stopPropagation();
            void copyText("value", serializeNodeForCopy(node));
          },
        },
        "Copy",
      ),
      isMasked
        ? html.button(
            {
              type: "button",
              className: computed(() =>
                isMasked.get() ? "json-mini-btn is-active" : "json-mini-btn",
              ),
              title: "Mask value for screenshots",
              "aria-pressed": computed(() => (isMasked.get() ? "true" : "false")),
              onclick: (event: Event) => {
                event.stopPropagation();
                togglePath(maskedPaths, node.path);
              },
            },
            Text(computed(() => (isMasked.get() ? "Unmask" : "Mask"))),
          )
        : null,
    );
  }

  function renderKeyPrefix(node: JsonTreeNode): Array<HTMLElement> | HTMLElement | null {
    if (node.key === null) return null;
    if (typeof node.key === "number") {
      return html.span({ className: "json-index" }, `${node.key}: `);
    }
    return [
      html.span({ className: "json-key" }, JSON.stringify(node.key)),
      html.span({ className: "json-punct" }, ": "),
    ];
  }

  function renderJsonNode(node: JsonTreeNode, isLast: boolean): HTMLElement {
    const createComma = () => (isLast ? null : html.span({ className: "json-punct" }, ","));
    const isContainer = node.kind === "object" || node.kind === "array";

    if (!isContainer || node.children.length === 0) {
      const isMasked = isContainer ? undefined : computed(() => maskedPaths.get().has(node.path));
      const valueEl = isContainer
        ? html.span({ className: "json-punct" }, summarizeContainer(node))
        : html.span(
            {
              className: computed(() =>
                isMasked?.get() ? "json-value is-masked" : `json-value is-${node.kind}`,
              ),
            },
            Text(computed(() => (isMasked?.get() ? '"•••"' : formatPrimitiveValue(node)))),
          );

      return html.div(
        { "data-path": node.path },
        html.div(
          { className: "json-row" },
          html.span({ className: "json-toggle-spacer", "aria-hidden": "true" }),
          renderKeyPrefix(node),
          valueEl,
          createComma(),
          renderNodeActions(node, isMasked),
        ),
      );
    }

    const openBrace = node.kind === "object" ? "{" : "[";
    const closeBrace = node.kind === "object" ? "}" : "]";
    const isCollapsed = computed(() => collapsedPaths.get().has(node.path));
    const isExpanded = computed(() => !isCollapsed.get());
    const disclosureGlyph = computed(() => (isCollapsed.get() ? "▸" : "▾"));

    return html.div(
      { "data-path": node.path },
      html.div(
        { className: "json-row" },
        html.button(
          {
            type: "button",
            className: "json-toggle",
            "aria-expanded": computed(() => (isCollapsed.get() ? "false" : "true")),
            "aria-label": computed(() =>
              isCollapsed.get() ? `Expand ${node.path}` : `Collapse ${node.path}`,
            ),
            onclick: () => togglePath(collapsedPaths, node.path),
          },
          Text(disclosureGlyph),
        ),
        renderKeyPrefix(node),
        When(isExpanded, () => html.span({ className: "json-punct" }, openBrace)),
        When(isCollapsed, () =>
          html.button(
            {
              type: "button",
              className: "json-collapsed-summary",
              onclick: () => togglePath(collapsedPaths, node.path),
            },
            summarizeContainer(node),
          ),
        ),
        When(isCollapsed, createComma),
        renderNodeActions(node),
      ),
      When(isExpanded, () =>
        html.div(
          { className: "json-children" },
          node.children.map((child, idx) =>
            renderJsonNode(child, idx === node.children.length - 1),
          ),
        ),
      ),
      When(isExpanded, () =>
        html.div(
          { className: "json-close-row" },
          html.span({ className: "json-toggle-spacer", "aria-hidden": "true" }),
          html.span({ className: "json-punct" }, closeBrace),
          createComma(),
        ),
      ),
    );
  }

  function replaceRawInput(nextText: string, resetTreeState = false): void {
    clearStatus();
    if (resetTreeState) {
      collapsedPaths.set(new Set());
      maskedPaths.set(new Set());
    }
    rawInput.set(nextText);
    if (textareaEl) {
      textareaEl.value = nextText;
    }
  }

  function createInputSection(): HTMLElement {
    const textarea = html.textarea({
      id: "json-input",
      className: computed(() =>
        errorMessage.get() ? "json-textarea is-invalid" : "json-textarea",
      ),
      value: rawInput.get(),
      rows: 10,
      spellcheck: false,
      autocomplete: "off",
      placeholder: 'Paste JSON here, e.g. {"service": "outils", "items": [1, 2, 3]}',
      "aria-invalid": computed(() => (errorMessage.get() ? "true" : "false")),
      "aria-describedby": "json-error",
      oninput: (event: Event) => {
        const target = event.currentTarget as HTMLTextAreaElement;
        clearStatus();
        rawInput.set(target.value);
      },
    });
    textareaEl = textarea;

    return html.section(
      { className: "panel json-input-panel", "aria-labelledby": "json-input-heading" },
      html.div(
        { className: "panel-header" },
        html.label(
          { htmlFor: "json-input", id: "json-input-heading", className: "panel-title" },
          "JSON input",
        ),
        html.div(
          { className: "button-group" },
          html.button(
            {
              type: "button",
              className: "tool-btn",
              disabled: isInvalidJson,
              onclick: () => {
                const result = parsed.get();
                if (result.ok) replaceRawInput(formatJsonText(result.rawText, 2));
              },
            },
            "Format (2)",
          ),
          html.button(
            {
              type: "button",
              className: "tool-btn",
              disabled: isInvalidJson,
              onclick: () => {
                const result = parsed.get();
                if (result.ok) replaceRawInput(formatJsonText(result.rawText, 4));
              },
            },
            "Format (4)",
          ),
          html.button(
            {
              type: "button",
              className: "tool-btn",
              disabled: isInvalidJson,
              onclick: () => {
                const result = parsed.get();
                if (result.ok) replaceRawInput(minifyJsonText(result.rawText));
              },
            },
            "Minify",
          ),
          html.button(
            {
              type: "button",
              className: "tool-btn",
              onclick: () => replaceRawInput(SAMPLE_JSON, true),
            },
            "Sample",
          ),
          html.button(
            {
              type: "button",
              className: "tool-btn",
              onclick: () => replaceRawInput("", true),
            },
            "Clear",
          ),
        ),
      ),
      textarea,
      html.p({ id: "json-error", className: "field-error", role: "alert" }, Text(errorMessage)),
    );
  }

  const treeHost = html.div({ className: "json-tree", "aria-label": "JSON tree" });
  let mountedTree: Node | Node[] | null = null;

  function syncTree(): void {
    const result = parsed.get();
    if (mountedTree) {
      dom.unmount(mountedTree);
      mountedTree = null;
    }
    if (!result.ok) return;

    const validPaths = collectAllPaths(result.tree);
    prunePathSet(maskedPaths, validPaths);
    prunePathSet(collapsedPaths, validPaths);

    mountedTree = dom.mount(treeHost, renderJsonNode(result.tree, true));
  }

  syncTree();
  parsed.subscribe(syncTree);

  return html.div(
    {
      className: computed(() => (cleanView.get() ? "tool-view is-clean-view" : "tool-view")),
    },
    When(showControls, () =>
      html.div(
        { className: "tool-header" },
        html.h1({ className: "page-title" }, "JSON Inspector"),
        html.p(
          { className: "page-subtitle" },
          "Format, validate, collapse fields, and mask sensitive values locally in your browser.",
        ),
      ),
    ),
    html.div(
      { className: "results-stack" },
      When(showControls, createInputSection),
      When(hasCopyError, () =>
        html.p({ className: "copy-error-note", role: "alert" }, Text(copyError)),
      ),
      When(hasValidJson, () =>
        html.section(
          { className: "panel json-tree-panel", "aria-labelledby": "json-tree-heading" },
          html.div(
            { className: "panel-header" },
            html.div(
              { className: "json-tree-title-group" },
              html.h2({ id: "json-tree-heading", className: "panel-title" }, "Tree view"),
              When(showControls, () => html.span({ className: "json-stats" }, Text(statsLabel))),
            ),
            html.div(
              { className: "button-group" },
              When(showControls, () =>
                html.button(
                  {
                    type: "button",
                    className: "tool-btn",
                    onclick: () => {
                      const result = parsed.get();
                      if (result.ok) {
                        void copyText("formatted JSON", formatJsonText(result.rawText, 2));
                      }
                    },
                  },
                  "Copy formatted",
                ),
              ),
              When(showControls, () =>
                html.button(
                  {
                    type: "button",
                    className: "tool-btn",
                    onclick: () => {
                      const result = parsed.get();
                      if (result.ok) void copyText("minified JSON", minifyJsonText(result.rawText));
                    },
                  },
                  "Copy minified",
                ),
              ),
              html.button(
                {
                  type: "button",
                  className: computed(() => (cleanView.get() ? "tool-btn is-active" : "tool-btn")),
                  "aria-pressed": computed(() => (cleanView.get() ? "true" : "false")),
                  onclick: () => cleanView.update((v) => !v),
                },
                Text(computed(() => (cleanView.get() ? "Exit clean view" : "Clean view"))),
              ),
            ),
          ),
          When(showControls, () =>
            html.div(
              { className: "json-tree-toolbar", role: "toolbar", "aria-label": "Tree controls" },
              html.button(
                {
                  type: "button",
                  className: "preset-btn",
                  onclick: () => setCollapsedMinDepth(null),
                },
                "Expand all",
              ),
              html.button(
                {
                  type: "button",
                  className: "preset-btn",
                  onclick: () => setCollapsedMinDepth(0),
                },
                "Collapse all",
              ),
              html.button(
                {
                  type: "button",
                  className: "preset-btn",
                  onclick: () => setCollapsedMinDepth(1),
                },
                "Depth 1",
              ),
              html.button(
                {
                  type: "button",
                  className: "preset-btn",
                  onclick: () => setCollapsedMinDepth(2),
                },
                "Depth 2",
              ),
              When(hasMaskedValues, () =>
                html.button(
                  {
                    type: "button",
                    className: "preset-btn",
                    onclick: () => maskedPaths.set(new Set()),
                  },
                  "Unmask all",
                ),
              ),
              When(hasStatusMessage, () =>
                html.span({ className: "json-status-pill" }, Text(statusMessage)),
              ),
            ),
          ),
          treeHost,
        ),
      ),
      html.div(
        { className: "sr-only", role: "status", "aria-live": "polite" },
        Text(statusMessage),
      ),
    ),
  );
}
