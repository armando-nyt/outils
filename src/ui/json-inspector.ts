import { html, list, onCleanup, replace } from "chico";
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
import { setText, setValue, type View } from "./view.js";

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

function togglePath(paths: Set<string>, path: string): void {
  if (!paths.delete(path)) paths.add(path);
}

function prunePaths(paths: Set<string>, validPaths: ReadonlySet<string>): void {
  for (const path of paths) {
    if (!validPaths.has(path)) paths.delete(path);
  }
}

export function JsonInspector(): View {
  let rawInput = SAMPLE_JSON;
  let parsed = parseJson(rawInput);
  let collapsedPaths = new Set<string>();
  const maskedPaths = new Set<string>();
  let cleanView = false;
  let statusMessage = "";
  let copyError = "";
  let statusTimer: ReturnType<typeof setTimeout> | undefined;
  let copyRequestId = 0;

  function clearStatus(): void {
    copyRequestId += 1;
    clearTimeout(statusTimer);
    statusMessage = "";
    copyError = "";
  }

  async function copyText(label: string, text: string): Promise<void> {
    const requestId = ++copyRequestId;
    const result = await copyToClipboard(text);
    if (requestId !== copyRequestId) return;

    if (result.ok) {
      clearTimeout(statusTimer);
      copyError = "";
      statusMessage = `Copied ${label}`;
      statusTimer = setTimeout(() => {
        statusMessage = "";
        renderFeedback();
      }, 1800);
    } else {
      statusMessage = "";
      copyError = result.reason;
    }
    renderFeedback();
  }

  function setInput(nextText: string): void {
    clearStatus();
    rawInput = nextText;
    parsed = parseJson(rawInput);
    if (parsed.ok) {
      const validPaths = collectAllPaths(parsed.tree);
      prunePaths(maskedPaths, validPaths);
      prunePaths(collapsedPaths, validPaths);
    }
    render();
  }

  function resetInput(nextText: string): void {
    collapsedPaths.clear();
    maskedPaths.clear();
    setInput(nextText);
  }

  function collapseFromDepth(minDepth: number): void {
    if (!parsed.ok) return;
    collapsedPaths = new Set(collectCollapsiblePaths(parsed.tree, minDepth));
    render();
  }

  function toggleCollapsed(path: string): void {
    togglePath(collapsedPaths, path);
    render();
  }

  function Button(className: string, label: string, onclick: () => void): HTMLButtonElement {
    return html.button({ type: "button", className, onclick }, label);
  }

  function NodeActions(node: JsonTreeNode, maskButton: HTMLElement | null): HTMLElement {
    return html.span(
      { className: "json-node-actions" },
      html.button(
        {
          type: "button",
          className: "json-mini-btn",
          title: `Copy path (${node.path})`,
          "aria-label": `Copy path ${node.path}`,
          onclick: () => void copyText(`path ${node.path}`, node.path),
        },
        "Path",
      ),
      html.button(
        {
          type: "button",
          className: "json-mini-btn",
          title: "Copy JSON value",
          "aria-label": `Copy value at ${node.path}`,
          onclick: () => void copyText("value", serializeNodeForCopy(node)),
        },
        "Copy",
      ),
      maskButton,
    );
  }

  function KeyPrefix(node: JsonTreeNode): HTMLElement[] | HTMLElement | null {
    if (node.key === null) return null;
    if (typeof node.key === "number") {
      return html.span({ className: "json-index" }, `${node.key}: `);
    }
    return [
      html.span({ className: "json-key" }, JSON.stringify(node.key)),
      html.span({ className: "json-punct" }, ": "),
    ];
  }

  function Punct(text: string): HTMLElement {
    return html.span({ className: "json-punct" }, text);
  }

  function ToggleSpacer(): HTMLElement {
    return html.span({ className: "json-toggle-spacer", "aria-hidden": "true" });
  }

  function JsonNode(node: JsonTreeNode, isLast: boolean): View {
    if (node.children.length > 0) return ContainerNode(node, isLast);
    return LeafNode(node, isLast);
  }

  function LeafNode(node: JsonTreeNode, isLast: boolean): View {
    const isContainer = node.kind === "object" || node.kind === "array";
    const value = isContainer ? Punct(summarizeContainer(node)) : html.span();
    const maskButton = isContainer
      ? null
      : html.button({
          type: "button",
          title: "Mask value for screenshots",
          onclick: () => {
            togglePath(maskedPaths, node.path);
            render();
          },
        });

    return {
      node: html.div(
        { "data-path": node.path },
        html.div(
          { className: "json-row" },
          ToggleSpacer(),
          KeyPrefix(node),
          value,
          isLast ? null : Punct(","),
          NodeActions(node, maskButton),
        ),
      ),
      render() {
        if (!maskButton) return;
        const masked = maskedPaths.has(node.path);
        value.className = masked ? "json-value is-masked" : `json-value is-${node.kind}`;
        setText(value, masked ? '"•••"' : formatPrimitiveValue(node));
        maskButton.className = masked ? "json-mini-btn is-active" : "json-mini-btn";
        maskButton.setAttribute("aria-pressed", String(masked));
        setText(maskButton, masked ? "Unmask" : "Mask");
      },
    };
  }

  function ContainerNode(node: JsonTreeNode, isLast: boolean): View {
    const [open, close] = node.kind === "object" ? ["{", "}"] : ["[", "]"];
    const lastChild = node.children.at(-1);
    const toggle = Button("json-toggle", "", () => toggleCollapsed(node.path));
    const openBrace = Punct(open);
    const summary = Button("json-collapsed-summary", summarizeContainer(node), () =>
      toggleCollapsed(node.path),
    );
    const collapsedComma = Punct(isLast ? "" : ",");
    const children = html.div({ className: "json-children" });
    const closeRow = html.div(
      { className: "json-close-row" },
      ToggleSpacer(),
      Punct(close),
      isLast ? null : Punct(","),
    );

    return {
      node: html.div(
        { "data-path": node.path },
        html.div(
          { className: "json-row" },
          toggle,
          KeyPrefix(node),
          openBrace,
          summary,
          collapsedComma,
          NodeActions(node, null),
        ),
        children,
        closeRow,
      ),
      render() {
        const collapsed = collapsedPaths.has(node.path);
        toggle.setAttribute("aria-expanded", String(!collapsed));
        toggle.setAttribute("aria-label", `${collapsed ? "Expand" : "Collapse"} ${node.path}`);
        setText(toggle, collapsed ? "▸" : "▾");
        openBrace.hidden = collapsed;
        summary.hidden = !collapsed;
        collapsedComma.hidden = !collapsed || isLast;
        children.hidden = collapsed;
        closeRow.hidden = collapsed;
        list(children, collapsed ? [] : node.children, {
          // Not the path: JSON may repeat a key, and both entries are shown.
          key: (child) => child,
          create: (child) => JsonNode(child, child === lastChild),
          update: (row) => row.render(),
        });
      },
    };
  }

  function InputPanel(): View {
    const textarea = html.textarea({
      id: "json-input",
      rows: 10,
      spellcheck: false,
      autocomplete: "off",
      placeholder: 'Paste JSON here, e.g. {"service": "outils", "items": [1, 2, 3]}',
      "aria-describedby": "json-error",
      oninput: () => setInput(textarea.value),
    });
    const error = html.p({ id: "json-error", className: "field-error", role: "alert" });
    const rewriteButtons = [
      Button("tool-btn", "Format (2)", () => setInput(formatJsonText(rawInput, 2))),
      Button("tool-btn", "Format (4)", () => setInput(formatJsonText(rawInput, 4))),
      Button("tool-btn", "Minify", () => setInput(minifyJsonText(rawInput))),
    ];

    return {
      node: html.section(
        { className: "panel json-input-panel", "aria-labelledby": "json-input-heading" },
        html.div(
          { className: "panel-header" },
          html.label(
            { htmlFor: "json-input", id: "json-input-heading", className: "panel-title" },
            "JSON input",
          ),
          html.div(
            { className: "button-group" },
            rewriteButtons,
            Button("tool-btn", "Sample", () => resetInput(SAMPLE_JSON)),
            Button("tool-btn", "Clear", () => resetInput("")),
          ),
        ),
        textarea,
        error,
      ),
      render() {
        setValue(textarea, rawInput);
        textarea.className = parsed.ok ? "json-textarea" : "json-textarea is-invalid";
        textarea.setAttribute("aria-invalid", String(!parsed.ok));
        setText(error, parsed.ok ? "" : parsed.error.message);
        for (const button of rewriteButtons) button.disabled = !parsed.ok;
      },
    };
  }

  function Toolbar(): View {
    const node = html.div({
      className: "json-tree-toolbar",
      role: "toolbar",
      "aria-label": "Tree controls",
    });
    const depthButtons = [
      Button("preset-btn", "Expand all", () => collapseFromDepth(Number.POSITIVE_INFINITY)),
      Button("preset-btn", "Collapse all", () => collapseFromDepth(0)),
      Button("preset-btn", "Depth 1", () => collapseFromDepth(1)),
      Button("preset-btn", "Depth 2", () => collapseFromDepth(2)),
    ];
    let unmaskAll: HTMLElement | null = null;

    return {
      node,
      render() {
        unmaskAll =
          maskedPaths.size === 0
            ? null
            : (unmaskAll ??
              Button("preset-btn", "Unmask all", () => {
                maskedPaths.clear();
                render();
              }));
        replace(
          node,
          depthButtons,
          unmaskAll,
          statusMessage ? html.span({ className: "json-status-pill" }, statusMessage) : null,
        );
      },
    };
  }

  function TreePanel(): View {
    const stats = html.span({ className: "json-stats" });
    const copyButtons = [
      Button("tool-btn", "Copy formatted", () => {
        void copyText("formatted JSON", formatJsonText(rawInput, 2));
      }),
      Button("tool-btn", "Copy minified", () => {
        void copyText("minified JSON", minifyJsonText(rawInput));
      }),
    ];
    const cleanViewButton = Button("tool-btn", "", () => {
      cleanView = !cleanView;
      render();
    });
    const header = html.div(
      { className: "panel-header" },
      html.div(
        { className: "json-tree-title-group" },
        html.h2({ id: "json-tree-heading", className: "panel-title" }, "Tree view"),
        stats,
      ),
      html.div({ className: "button-group" }, copyButtons, cleanViewButton),
    );
    const tree = html.div({ className: "json-tree", "aria-label": "JSON tree" });
    const node = html.section({
      className: "panel json-tree-panel",
      "aria-labelledby": "json-tree-heading",
    });

    return {
      node,
      render() {
        if (!parsed.ok) return;
        const { totalNodes, maxDepth, byteLength } = parsed.stats;
        const nodeWord = totalNodes === 1 ? "node" : "nodes";
        setText(
          stats,
          `${totalNodes.toLocaleString("en-US")} ${nodeWord} · depth ${maxDepth} · ${formatByteSize(byteLength)}`,
        );
        stats.hidden = cleanView;
        for (const button of copyButtons) button.hidden = cleanView;
        cleanViewButton.className = cleanView ? "tool-btn is-active" : "tool-btn";
        cleanViewButton.setAttribute("aria-pressed", String(cleanView));
        setText(cleanViewButton, cleanView ? "Exit clean view" : "Clean view");

        toolbar = cleanView ? null : (toolbar ?? Toolbar());
        replace(node, header, toolbar?.node, tree);

        // Each parse makes a new tree object, so an edit rebuilds the rows.
        list(tree, [parsed.tree], {
          key: (root) => root,
          create: (root) => JsonNode(root, true),
          update: (row) => row.render(),
        });
      },
    };
  }

  const header = html.div(
    { className: "tool-header" },
    html.h1({ className: "page-title" }, "JSON Inspector"),
    html.p(
      { className: "page-subtitle" },
      "Format, validate, collapse fields, and mask sensitive values locally in your browser.",
    ),
  );
  const stack = html.div({ className: "results-stack" });
  const liveStatus = html.div({ className: "sr-only", role: "status", "aria-live": "polite" });
  const node = html.div(header, stack);
  onCleanup(node, clearStatus);

  // Removed views are finished for good, so each is made again when next shown.
  let inputPanel: View | null = null;
  let copyErrorNote: HTMLElement | null = null;
  let treePanel: View | null = null;
  let toolbar: View | null = null;

  function render(): void {
    node.className = cleanView ? "tool-view is-clean-view" : "tool-view";
    header.hidden = cleanView;

    inputPanel = cleanView ? null : (inputPanel ?? InputPanel());
    inputPanel?.render();
    treePanel = parsed.ok ? (treePanel ?? TreePanel()) : null;
    treePanel?.render();
    if (!treePanel) toolbar = null;
    renderFeedback();
  }

  // Copy messages change on their own, and a large tree is slow to walk for them.
  function renderFeedback(): void {
    toolbar?.render();
    copyErrorNote = copyError
      ? (copyErrorNote ?? html.p({ className: "copy-error-note", role: "alert" }))
      : null;
    if (copyErrorNote) setText(copyErrorNote, copyError);
    setText(liveStatus, statusMessage);
    replace(stack, inputPanel?.node, copyErrorNote, treePanel?.node, liveStatus);
  }

  render();
  return { node, render };
}
