import { computed, dom, html, signal, Text, When } from "chico";
import {
  collectCollapsiblePaths,
  formatJson,
  type JsonTreeNode,
  minifyJson,
  parseJson,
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

function formatPrimitiveValue(node: JsonTreeNode): string {
  if (node.kind === "string") return JSON.stringify(node.value);
  if (node.kind === "null") return "null";
  return String(node.value);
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
  const showInputPanel = computed(() => !cleanView.get());
  const showTreeControls = computed(() => !cleanView.get());
  const hasMaskedValues = computed(() => maskedPaths.get().size > 0);
  const hasCopyError = computed(() => copyError.get().length > 0);
  const hasStatusMessage = computed(() => statusMessage.get().length > 0);

  const errorMessage = computed(() => {
    const result = parsed.get();
    if (result.ok) return "";
    const { message, line, column } = result.error;
    if (line !== undefined && column !== undefined) {
      return `${message} (line ${line}, column ${column})`;
    }
    return message;
  });

  const statsLabel = computed(() => {
    const result = parsed.get();
    if (!result.ok) return "";
    const { totalNodes, maxDepth, byteLength } = result.stats;
    const nodeWord = totalNodes === 1 ? "node" : "nodes";
    return `${totalNodes.toLocaleString("en-US")} ${nodeWord} · depth ${maxDepth} · ${formatByteSize(byteLength)}`;
  });

  function toggleCollapse(path: string): void {
    const next = new Set(collapsedPaths.get());
    if (next.has(path)) {
      next.delete(path);
    } else {
      next.add(path);
    }
    collapsedPaths.set(next);
  }

  function toggleMask(path: string): void {
    const next = new Set(maskedPaths.get());
    if (next.has(path)) {
      next.delete(path);
    } else {
      next.add(path);
    }
    maskedPaths.set(next);
  }

  function setCollapsedMinDepth(minDepth: number | null): void {
    const result = parsed.get();
    if (!result.ok) return;
    if (minDepth === null) {
      collapsedPaths.set(new Set());
      return;
    }
    collapsedPaths.set(new Set(collectCollapsiblePaths(result.tree, minDepth)));
  }

  function renderNodeActions(node: JsonTreeNode): HTMLElement {
    const isPrimitive = node.kind !== "object" && node.kind !== "array";
    const isMasked = computed(() => maskedPaths.get().has(node.path));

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
            const serialized =
              node.kind === "string" ? String(node.value) : formatJson(node.value, 2);
            void copyText("value", serialized);
          },
        },
        "Copy",
      ),
      isPrimitive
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
                toggleMask(node.path);
              },
            },
            Text(computed(() => (isMasked.get() ? "Unmask" : "Mask"))),
          )
        : null,
    );
  }

  function renderKeyPrefix(node: JsonTreeNode): HTMLElement | null {
    if (node.key === null) return null;
    if (typeof node.key === "number") {
      return html.span({ className: "json-index" }, `${node.key}: `);
    }
    return html.span(
      { className: "json-key-wrap" },
      html.span({ className: "json-key" }, JSON.stringify(node.key)),
      html.span({ className: "json-punct" }, ": "),
    );
  }

  function renderJsonNode(node: JsonTreeNode, isLast: boolean): HTMLElement {
    const trailingComma = isLast ? null : html.span({ className: "json-punct" }, ",");
    const isContainer = node.kind === "object" || node.kind === "array";

    if (!isContainer || node.childCount === 0) {
      if (isContainer) {
        return html.div(
          {
            className: "json-node json-leaf",
            role: "treeitem",
            "data-path": node.path,
          },
          html.div(
            { className: "json-row" },
            html.span({ className: "json-toggle-spacer", "aria-hidden": "true" }),
            renderKeyPrefix(node),
            html.span({ className: "json-punct" }, summarizeContainer(node)),
            trailingComma,
            renderNodeActions(node),
          ),
        );
      }

      const isMasked = computed(() => maskedPaths.get().has(node.path));
      const renderedText = computed(() => (isMasked.get() ? '"•••"' : formatPrimitiveValue(node)));
      const valueClass = computed(() =>
        isMasked.get() ? "json-value is-masked" : `json-value is-${node.kind}`,
      );

      return html.div(
        {
          className: "json-node json-leaf",
          role: "treeitem",
          "data-path": node.path,
        },
        html.div(
          { className: "json-row" },
          html.span({ className: "json-toggle-spacer", "aria-hidden": "true" }),
          renderKeyPrefix(node),
          html.span({ className: valueClass }, Text(renderedText)),
          trailingComma,
          renderNodeActions(node),
        ),
      );
    }

    const openBrace = node.kind === "object" ? "{" : "[";
    const closeBrace = node.kind === "object" ? "}" : "]";
    const isCollapsed = computed(() => collapsedPaths.get().has(node.path));
    const isExpanded = computed(() => !isCollapsed.get());
    const disclosureGlyph = computed(() => (isCollapsed.get() ? "▸" : "▾"));

    return html.div(
      {
        className: computed(() =>
          isCollapsed.get() ? "json-node json-branch is-collapsed" : "json-node json-branch",
        ),
        role: "treeitem",
        "aria-expanded": computed(() => (isCollapsed.get() ? "false" : "true")),
        "data-path": node.path,
      },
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
            onclick: () => toggleCollapse(node.path),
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
              onclick: () => toggleCollapse(node.path),
            },
            summarizeContainer(node),
          ),
        ),
        When(isCollapsed, () => trailingComma),
        renderNodeActions(node),
      ),
      When(isExpanded, () =>
        html.div(
          { className: "json-children", role: "group" },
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
          trailingComma,
        ),
      ),
    );
  }

  const textarea = html.textarea({
    id: "json-input",
    className: computed(() => (errorMessage.get() ? "json-textarea is-invalid" : "json-textarea")),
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

  function replaceRawInput(nextText: string, resetTreeState = false): void {
    clearStatus();
    if (resetTreeState) {
      collapsedPaths.set(new Set());
      maskedPaths.set(new Set());
    }
    rawInput.set(nextText);
    textarea.value = nextText;
  }

  const treeHost = html.div({ className: "json-tree", role: "tree", "aria-label": "JSON tree" });
  let mountedTree: Node | Node[] | null = null;

  function syncTree(): void {
    const result = parsed.get();
    if (mountedTree) {
      dom.unmount(mountedTree);
      mountedTree = null;
    }
    if (!result.ok) return;
    mountedTree = dom.mount(treeHost, renderJsonNode(result.tree, true));
  }

  syncTree();
  parsed.subscribe(syncTree);

  return html.div(
    {
      className: computed(() => (cleanView.get() ? "tool-view is-clean-view" : "tool-view")),
    },
    When(showInputPanel, () =>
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
      { className: "json-inspector-main" },
      When(showInputPanel, () =>
        html.section(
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
                  disabled: computed(() => !hasValidJson.get()),
                  onclick: () => {
                    const result = parsed.get();
                    if (result.ok) replaceRawInput(formatJson(result.value, 2));
                  },
                },
                "Format (2)",
              ),
              html.button(
                {
                  type: "button",
                  className: "tool-btn",
                  disabled: computed(() => !hasValidJson.get()),
                  onclick: () => {
                    const result = parsed.get();
                    if (result.ok) replaceRawInput(formatJson(result.value, 4));
                  },
                },
                "Format (4)",
              ),
              html.button(
                {
                  type: "button",
                  className: "tool-btn",
                  disabled: computed(() => !hasValidJson.get()),
                  onclick: () => {
                    const result = parsed.get();
                    if (result.ok) replaceRawInput(minifyJson(result.value));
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
        ),
      ),
      When(hasCopyError, () =>
        html.p({ className: "copy-error-note", role: "alert" }, Text(copyError)),
      ),
      When(hasValidJson, () =>
        html.section(
          { className: "panel json-tree-panel", "aria-labelledby": "json-tree-heading" },
          html.div(
            { className: "panel-header json-tree-header" },
            html.div(
              { className: "json-tree-title-group" },
              html.h2({ id: "json-tree-heading", className: "panel-title" }, "Tree view"),
              When(showTreeControls, () =>
                html.span({ className: "json-stats" }, Text(statsLabel)),
              ),
            ),
            html.div(
              { className: "button-group" },
              When(showTreeControls, () =>
                html.button(
                  {
                    type: "button",
                    className: "tool-btn",
                    onclick: () => {
                      const result = parsed.get();
                      if (result.ok) void copyText("formatted JSON", formatJson(result.value, 2));
                    },
                  },
                  "Copy formatted",
                ),
              ),
              When(showTreeControls, () =>
                html.button(
                  {
                    type: "button",
                    className: "tool-btn",
                    onclick: () => {
                      const result = parsed.get();
                      if (result.ok) void copyText("minified JSON", minifyJson(result.value));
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
          When(showTreeControls, () =>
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
