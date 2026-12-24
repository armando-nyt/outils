import { html, onCleanup, replace } from "chico";
import {
  type CidrCalculation,
  calculateCidr,
  formatIpv4,
  ipv4ToOctets,
  parseCidr,
  parseIpv4,
  parsePrefix,
} from "../cidr/index.js";
import { createCopier } from "./copy.js";
import { Reference } from "./reference.js";
import { fitToText, setText, setValue, type View } from "./view.js";

const COMMON_PREFIXES = [8, 16, 20, 22, 24, 26, 28, 30, 31, 32] as const;

type ResultField = {
  id: string;
  label: string;
  value: (calc: CidrCalculation) => string | null;
  display?: (calc: CidrCalculation) => string;
};

const RESULT_FIELDS: readonly ResultField[] = [
  { id: "cidr", label: "CIDR notation", value: (calc) => calc.cidrNotation },
  { id: "network", label: "Network address", value: (calc) => calc.networkAddress },
  { id: "subnet-mask", label: "Subnet mask", value: (calc) => calc.subnetMask },
  { id: "wildcard-mask", label: "Wildcard mask", value: (calc) => calc.wildcardMask },
  {
    id: "broadcast",
    label: "Broadcast address",
    value: (calc) => calc.broadcastAddress,
    display: (calc) => calc.broadcastAddress ?? "Not applicable",
  },
  { id: "first-usable", label: "First usable address", value: (calc) => calc.firstUsableAddress },
  { id: "last-usable", label: "Last usable address", value: (calc) => calc.lastUsableAddress },
  {
    id: "total-addresses",
    label: "Total addresses",
    value: (calc) => String(calc.totalAddresses),
    display: (calc) => formatCount(calc.totalAddresses),
  },
  {
    id: "usable-hosts",
    label: "Usable host addresses",
    value: (calc) => String(calc.usableHostAddresses),
    display: (calc) => formatCount(calc.usableHostAddresses),
  },
];

function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

function describeHosts(count: number, adjective = ""): string {
  return `${formatCount(count)} ${adjective}${count === 1 ? "host" : "hosts"}`;
}

function describeSpecialSemantics(calc: CidrCalculation): string {
  if (calc.kind === "point-to-point") {
    return "/31 point-to-point network (RFC 3021): both addresses are usable host addresses and there is no broadcast address.";
  }
  if (calc.kind === "host") {
    return "/32 host route: represents a single IPv4 address with no broadcast address.";
  }
  return "";
}

export function CidrCalculator(): View {
  let ip = "192.168.1.10";
  let prefix = "24";
  let lastValidPrefix = "24";
  let calculation: CidrCalculation | null = null;
  const copier = createCopier(render);

  function setInputs(next: { ip?: string; prefix?: string }): void {
    copier.clear();
    ip = next.ip ?? ip;
    prefix = next.prefix ?? prefix;
    calculate();
    render();
  }

  function calculate(): void {
    const parsedIp = parseIpv4(ip);
    const parsedPrefix = parsePrefix(prefix);
    if (parsedPrefix.ok) lastValidPrefix = String(parsedPrefix.value);
    calculation =
      parsedIp.ok && parsedPrefix.ok ? calculateCidr(parsedIp.value, parsedPrefix.value) : null;
  }

  function CopyButton(
    key: string,
    label: string,
    value: (calc: CidrCalculation) => string | null,
  ): View {
    return copier.Button({
      key,
      label,
      value: () => calculation && value(calculation),
      message: (copied) => `Copied ${label}: ${copied}`,
    });
  }

  function ResultRow(field: ResultField): View {
    const value = html.code({ className: "result-value" });
    const copyButton = CopyButton(field.id, field.label, field.value);

    return {
      node: html.div(
        { className: "result-row", "data-field": field.id },
        html.dt({ className: "result-label" }, field.label),
        html.dd({ className: "result-value-group" }, value, copyButton.node),
      ),
      render() {
        if (!calculation) return;
        setText(value, (field.display ?? field.value)(calculation) ?? "");
        copyButton.render();
      },
    };
  }

  function BitCell(index: number): View {
    const node = html.span({ "data-bit-index": index });
    return {
      node,
      render() {
        if (!calculation) return;
        const { networkBitCount, binaryAddress } = calculation;
        const role = index < networkBitCount ? "network" : "host";
        const isBoundary = networkBitCount < 32 && index === networkBitCount - 1;
        node.className = `bit-cell is-${role}${isBoundary ? " is-boundary" : ""}`;
        node.dataset.bitRole = role;
        setText(node, binaryAddress[index] ?? "0");
      },
    };
  }

  function OctetCard(octetIndex: number): View {
    const decimal = html.code({ className: "octet-decimal" });
    const cells = Array.from({ length: 8 }, (_, bit) => BitCell(octetIndex * 8 + bit));

    return {
      node: html.div(
        { className: "octet-card" },
        html.div(
          { className: "octet-header" },
          html.span({ className: "octet-label" }, `Octet ${octetIndex + 1}`),
          decimal,
        ),
        html.div(
          { className: "octet-bits" },
          cells.map((cell) => cell.node),
        ),
      ),
      render() {
        if (!calculation) return;
        setText(decimal, String(ipv4ToOctets(calculation.inputInt)[octetIndex]));
        for (const cell of cells) cell.render();
      },
    };
  }

  function BitVisualizer(): View {
    const copyButton = CopyButton("binary", "binary representation", (calc) =>
      calc.binaryOctets.join("."),
    );
    const networkBits = html.span();
    const hostBits = html.span();
    const octets = [0, 1, 2, 3].map(OctetCard);
    const dotted = html.code({ className: "binary-dotted" });

    return {
      node: html.section(
        { className: "panel binary-panel", "aria-labelledby": "binary-heading" },
        html.div(
          { className: "panel-header" },
          html.h2({ id: "binary-heading", className: "panel-title" }, "Binary representation"),
          copyButton.node,
        ),
        html.div(
          { className: "bit-legend" },
          html.span(
            { className: "legend-item" },
            html.span({ className: "legend-swatch is-network", "aria-hidden": true }),
            networkBits,
          ),
          html.span(
            { className: "legend-item" },
            html.span({ className: "legend-swatch is-host", "aria-hidden": true }),
            hostBits,
          ),
        ),
        html.div(
          { className: "octets-grid" },
          octets.map((octet) => octet.node),
        ),
        html.p({ className: "binary-summary" }, dotted),
      ),
      render() {
        if (!calculation) return;
        copyButton.render();
        setText(networkBits, `Network bits (${calculation.networkBitCount})`);
        setText(hostBits, `Host bits (${calculation.hostBitCount})`);
        for (const octet of octets) octet.render();
        setText(dotted, calculation.binaryOctets.join("."));
      },
    };
  }

  function Results(): View {
    const rows = RESULT_FIELDS.map(ResultRow);
    const headline = html.p({ className: "headline" });
    const details = html.section(
      { className: "panel results-panel", "aria-labelledby": "results-heading" },
      html.h2({ id: "results-heading", className: "sr-only" }, "Subnet details"),
      html.dl(
        { className: "results-list" },
        rows.map((row) => row.node),
      ),
    );
    const bits = BitVisualizer();
    const node = html.div({ className: "results-stack" });
    let semanticsNote: HTMLElement | null = null;
    let copyErrorNote: HTMLElement | null = null;

    return {
      node,
      render() {
        if (!calculation) return;
        setText(headline, describeHosts(calculation.usableHostAddresses, "usable "));
        for (const row of rows) row.render();
        bits.render();

        const semantics = describeSpecialSemantics(calculation);
        semanticsNote = semantics
          ? (semanticsNote ?? html.p({ className: "semantics-note", role: "status" }))
          : null;
        if (semanticsNote) setText(semanticsNote, semantics);
        copyErrorNote = copier.error
          ? (copyErrorNote ?? html.p({ className: "copy-error-note", role: "alert" }))
          : null;
        if (copyErrorNote) setText(copyErrorNote, copier.error);
        replace(node, headline, semanticsNote, copyErrorNote, bits.node, details);
      },
    };
  }

  const ipField = html.input({
    id: "ipv4-input",
    "data-main-field": "",
    type: "text",
    inputMode: "decimal",
    autocomplete: "off",
    spellcheck: false,
    placeholder: "192.168.1.10",
    "aria-describedby": "ipv4-hint ipv4-error",
    onpaste: (event) => {
      const pasted = event.clipboardData?.getData("text");
      if (!pasted?.includes("/")) return;

      const parsed = parseCidr(pasted);
      if (!parsed.ok) return;

      event.preventDefault();
      setInputs({ ip: formatIpv4(parsed.value.ip), prefix: String(parsed.value.prefix) });
    },
    oninput: () => setInputs({ ip: ipField.value }),
  });
  const ipError = html.p({ id: "ipv4-error", className: "field-error", role: "alert" });

  const prefixField = html.input({
    id: "prefix-input",
    type: "text",
    inputMode: "numeric",
    autocomplete: "off",
    spellcheck: false,
    placeholder: "24",
    "aria-describedby": "prefix-error",
    oninput: () => setInputs({ prefix: prefixField.value }),
  });
  const prefixError = html.p({ id: "prefix-error", className: "field-error", role: "alert" });

  const prefixSlider = html.input({
    id: "prefix-slider",
    type: "range",
    className: "prefix-slider",
    min: "0",
    max: "32",
    step: "1",
    "aria-label": "Prefix length slider",
    oninput: () => setInputs({ prefix: prefixSlider.value }),
  });

  const presets = COMMON_PREFIXES.map((preset) => ({
    preset: String(preset),
    hint: describeHosts(calculateCidr(0, preset).usableHostAddresses),
    node: html.button(
      { type: "button", onclick: () => setInputs({ prefix: String(preset) }) },
      `/${preset}`,
    ),
  }));

  const main = html.div({ className: "tool-main has-reference" });
  const inputPanel = html.section(
    { className: "hero input-panel", "aria-labelledby": "input-heading" },
    html.h2({ id: "input-heading", className: "sr-only" }, "CIDR input"),
    html.div(
      { className: "hero-line" },
      html.div(
        { className: "field-group hero-part is-network" },
        html.label({ htmlFor: "ipv4-input", className: "field-label" }, "IPv4 address"),
        ipField,
        html.p({ id: "ipv4-hint", className: "field-hint" }, "Paste a full CIDR to fill both"),
        ipError,
      ),
      html.div(
        { className: "field-group hero-part is-prefix" },
        html.label({ htmlFor: "prefix-input", className: "field-label" }, "Prefix length"),
        html.div(
          { className: "prefix-input-row" },
          html.span({ className: "prefix-slash", "aria-hidden": true }, "/"),
          prefixField,
        ),
        prefixError,
      ),
    ),
    html.div(
      { className: "slider-row" },
      html.div(
        { className: "slider-labels" },
        ["/0", "/8", "/16", "/24", "/32"].map((bound) =>
          html.span({ className: "slider-bound" }, bound),
        ),
      ),
      prefixSlider,
    ),
  );
  const reference = Reference({
    title: "Prefix sizes",
    label: "Common prefix lengths",
    rows: presets.map(({ node, hint }) => ({ term: node, meaning: hint })),
  });
  const liveStatus = html.div({ className: "sr-only", role: "status", "aria-live": "polite" });
  let results: View | null = null;

  function render(): void {
    const parsedIp = parseIpv4(ip);
    const parsedPrefix = parsePrefix(prefix);

    setValue(ipField, ip);
    fitToText(ipField);
    ipField.className = parsedIp.ok ? "hero-input" : "hero-input is-invalid";
    ipField.setAttribute("aria-invalid", String(!parsedIp.ok));
    setText(ipError, parsedIp.ok ? "" : parsedIp.error);

    setValue(prefixField, prefix);
    fitToText(prefixField);
    prefixField.className = parsedPrefix.ok ? "hero-input" : "hero-input is-invalid";
    prefixField.setAttribute("aria-invalid", String(!parsedPrefix.ok));
    setText(prefixError, parsedPrefix.ok ? "" : parsedPrefix.error);

    setValue(prefixSlider, lastValidPrefix);
    prefixSlider.setAttribute("aria-valuetext", `/${lastValidPrefix}`);
    for (const { preset, node } of presets) {
      const isActive = parsedPrefix.ok && preset === lastValidPrefix;
      node.className = isActive ? "preset-btn is-active" : "preset-btn";
      node.setAttribute("aria-pressed", String(isActive));
    }

    results = calculation ? (results ?? Results()) : null;
    results?.render();
    setText(liveStatus, copier.announcement);
    replace(main, inputPanel, results?.node, reference, liveStatus);
  }

  const node = html.div(
    { className: "tool-view" },
    html.h1({ className: "sr-only" }, "IPv4 CIDR Calculator"),
    main,
  );
  onCleanup(node, copier.clear);

  calculate();
  render();
  return { node, render };
}
