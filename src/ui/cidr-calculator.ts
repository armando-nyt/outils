import type { Readable } from "chico";
import { computed, html, signal, Text, When } from "chico";
import { formatBuildLabel } from "../build-info.js";
import {
  type CidrCalculation,
  calculateCidr,
  formatIpv4,
  ipv4ToOctets,
  parseCidr,
  parseIpv4,
  parsePrefix,
} from "../cidr/index.js";
import { copyToClipboard } from "./clipboard.js";

const COMMON_PREFIXES = [8, 16, 22, 24, 30, 31, 32] as const;

type ResultRowConfig = {
  id: string;
  label: string;
  value: Readable<string>;
  copyValue: Readable<string | null>;
};

function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

export function CidrCalculator(): HTMLElement {
  const ipInput = signal("192.168.1.10");
  const prefixInput = signal("24");
  const lastValidPrefix = signal("24");
  const copiedKey = signal<string | null>(null);
  const copyError = signal("");
  const copyAnnouncement = signal("");
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  let copyRequestId = 0;

  function clearCopyState(): void {
    copyRequestId += 1;
    if (copyTimer !== null) {
      clearTimeout(copyTimer);
      copyTimer = null;
    }
    copiedKey.set(null);
    copyError.set("");
    copyAnnouncement.set("");
  }

  const parsedIp = computed(() => parseIpv4(ipInput.get()));
  const parsedPrefix = computed(() => parsePrefix(prefixInput.get()));

  const ipError = computed(() => {
    const result = parsedIp.get();
    return result.ok ? "" : result.error;
  });

  const prefixError = computed(() => {
    const result = parsedPrefix.get();
    return result.ok ? "" : result.error;
  });

  const calculation = computed<CidrCalculation | null>(() => {
    const ipResult = parsedIp.get();
    const prefixResult = parsedPrefix.get();
    if (!ipResult.ok || !prefixResult.ok) return null;
    return calculateCidr(ipResult.value, prefixResult.value);
  });

  const hasValidCalculation = computed(() => calculation.get() !== null);
  const hasCopyError = computed(() => copyError.get().length > 0);

  const sliderAriaValueText = computed(() => `/${lastValidPrefix.get()}`);

  const activePrefix = computed(() => {
    const result = parsedPrefix.get();
    return result.ok ? result.value : null;
  });

  const specialSemanticsNote = computed(() => {
    const calc = calculation.get();
    if (!calc) return "";
    if (calc.kind === "point-to-point") {
      return "/31 point-to-point network (RFC 3021): both addresses are usable host addresses and there is no broadcast address.";
    }
    if (calc.kind === "host") {
      return "/32 host route: represents a single IPv4 address with no broadcast address.";
    }
    return "";
  });

  const hasSpecialSemanticsNote = computed(() => specialSemanticsNote.get().length > 0);

  async function handleCopy(key: string, label: string, value: string | null): Promise<void> {
    if (value === null) return;

    const requestId = ++copyRequestId;
    if (copyTimer !== null) {
      clearTimeout(copyTimer);
      copyTimer = null;
    }

    const result = await copyToClipboard(value);
    if (requestId !== copyRequestId) return;

    if (result.ok) {
      copyError.set("");
      copiedKey.set(key);
      copyAnnouncement.set(`Copied ${label}: ${value}`);
      copyTimer = setTimeout(() => {
        if (requestId !== copyRequestId) return;
        copiedKey.set(null);
        copyAnnouncement.set("");
        copyTimer = null;
      }, 1800);
    } else {
      copiedKey.set(null);
      copyError.set(result.reason);
      copyAnnouncement.set(result.reason);
    }
  }

  function createCopyButton(
    key: string,
    label: string,
    copyValue: Readable<string | null>,
  ): HTMLButtonElement {
    const isCopied = computed(() => copiedKey.get() === key);
    const isDisabled = computed(() => copyValue.get() === null);
    const buttonText = computed(() => (isCopied.get() ? "Copied" : "Copy"));
    const buttonClass = computed(() => (isCopied.get() ? "copy-btn is-copied" : "copy-btn"));

    return html.button(
      {
        type: "button",
        className: buttonClass,
        disabled: isDisabled,
        "aria-label": `Copy ${label}`,
        onclick: () => {
          void handleCopy(key, label, copyValue.get());
        },
      },
      Text(buttonText),
    );
  }

  function createResultRow(config: ResultRowConfig): HTMLElement {
    return html.div(
      { className: "result-row", "data-field": config.id },
      html.dt({ className: "result-label" }, config.label),
      html.dd(
        { className: "result-value-group" },
        html.code({ className: "result-value" }, Text(config.value)),
        createCopyButton(config.id, config.label, config.copyValue),
      ),
    );
  }

  const ipField = html.input({
    id: "ipv4-input",
    type: "text",
    className: computed(() => (ipError.get() ? "text-input is-invalid" : "text-input")),
    value: ipInput.get(),
    inputMode: "decimal",
    autocomplete: "off",
    spellcheck: false,
    placeholder: "192.168.1.10",
    "aria-invalid": computed(() => (ipError.get() ? "true" : "false")),
    "aria-describedby": "ipv4-hint ipv4-error",
    onpaste: (event: Event) => {
      const clipboardEvent = event as ClipboardEvent;
      const pasted = clipboardEvent.clipboardData?.getData("text");
      if (!pasted?.includes("/")) return;

      const parsed = parseCidr(pasted);
      if (!parsed.ok) return;

      clipboardEvent.preventDefault();
      const nextIp = formatIpv4(parsed.value.ip);
      const nextPrefix = String(parsed.value.prefix);
      clearCopyState();
      ipInput.set(nextIp);
      prefixInput.set(nextPrefix);
      lastValidPrefix.set(nextPrefix);
      ipField.value = nextIp;
      prefixNumberField.value = nextPrefix;
    },
    oninput: (event: Event) => {
      const target = event.currentTarget as HTMLInputElement;
      clearCopyState();
      ipInput.set(target.value);
    },
  });

  const prefixNumberField = html.input({
    id: "prefix-input",
    type: "text",
    className: computed(() =>
      prefixError.get()
        ? "text-input prefix-text-input is-invalid"
        : "text-input prefix-text-input",
    ),
    value: prefixInput.get(),
    inputMode: "numeric",
    autocomplete: "off",
    spellcheck: false,
    placeholder: "24",
    "aria-invalid": computed(() => (prefixError.get() ? "true" : "false")),
    "aria-describedby": "prefix-error",
    oninput: (event: Event) => {
      const target = event.currentTarget as HTMLInputElement;
      clearCopyState();
      prefixInput.set(target.value);
      const parsed = parsePrefix(target.value);
      if (parsed.ok) {
        lastValidPrefix.set(String(parsed.value));
      }
    },
  });

  function setPrefixValue(prefix: number): void {
    const next = String(prefix);
    clearCopyState();
    prefixInput.set(next);
    lastValidPrefix.set(next);
    prefixNumberField.value = next;
  }

  const prefixSlider = html.input({
    id: "prefix-slider",
    type: "range",
    className: "prefix-slider",
    min: "0",
    max: "32",
    step: "1",
    value: lastValidPrefix,
    "aria-label": "Prefix length slider",
    "aria-valuetext": sliderAriaValueText,
    oninput: (event: Event) => {
      const target = event.currentTarget as HTMLInputElement;
      clearCopyState();
      prefixInput.set(target.value);
      lastValidPrefix.set(target.value);
      prefixNumberField.value = target.value;
    },
  });

  const resultRows: ResultRowConfig[] = [
    {
      id: "cidr",
      label: "CIDR notation",
      value: computed(() => calculation.get()?.cidrNotation ?? "—"),
      copyValue: computed(() => calculation.get()?.cidrNotation ?? null),
    },
    {
      id: "network",
      label: "Network address",
      value: computed(() => calculation.get()?.networkAddress ?? "—"),
      copyValue: computed(() => calculation.get()?.networkAddress ?? null),
    },
    {
      id: "subnet-mask",
      label: "Subnet mask",
      value: computed(() => calculation.get()?.subnetMask ?? "—"),
      copyValue: computed(() => calculation.get()?.subnetMask ?? null),
    },
    {
      id: "wildcard-mask",
      label: "Wildcard mask",
      value: computed(() => calculation.get()?.wildcardMask ?? "—"),
      copyValue: computed(() => calculation.get()?.wildcardMask ?? null),
    },
    {
      id: "broadcast",
      label: "Broadcast address",
      value: computed(() => {
        const calc = calculation.get();
        if (!calc) return "—";
        return calc.broadcastAddress ?? "Not applicable";
      }),
      copyValue: computed(() => calculation.get()?.broadcastAddress ?? null),
    },
    {
      id: "first-usable",
      label: "First usable address",
      value: computed(() => calculation.get()?.firstUsableAddress ?? "—"),
      copyValue: computed(() => calculation.get()?.firstUsableAddress ?? null),
    },
    {
      id: "last-usable",
      label: "Last usable address",
      value: computed(() => calculation.get()?.lastUsableAddress ?? "—"),
      copyValue: computed(() => calculation.get()?.lastUsableAddress ?? null),
    },
    {
      id: "total-addresses",
      label: "Total addresses",
      value: computed(() => {
        const calc = calculation.get();
        return calc ? formatCount(calc.totalAddresses) : "—";
      }),
      copyValue: computed(() => {
        const calc = calculation.get();
        return calc ? String(calc.totalAddresses) : null;
      }),
    },
    {
      id: "usable-hosts",
      label: "Usable host addresses",
      value: computed(() => {
        const calc = calculation.get();
        return calc ? formatCount(calc.usableHostAddresses) : "—";
      }),
      copyValue: computed(() => {
        const calc = calculation.get();
        return calc ? String(calc.usableHostAddresses) : null;
      }),
    },
  ];

  const dottedBinary = computed(() => {
    const calc = calculation.get();
    return calc ? calc.binaryOctets.join(".") : null;
  });

  const networkBitCountLabel = computed(() => {
    const calc = calculation.get();
    return calc ? `Network bits (${calc.networkBitCount})` : "Network bits";
  });

  const hostBitCountLabel = computed(() => {
    const calc = calculation.get();
    return calc ? `Host bits (${calc.hostBitCount})` : "Host bits";
  });

  function BitVisualizer(): HTMLElement {
    const octetCards = [0, 1, 2, 3].map((octetIndex) => {
      const octetDecimal = computed(() => {
        const calc = calculation.get();
        if (!calc) return "—";
        return String(ipv4ToOctets(calc.inputInt)[octetIndex]);
      });

      const bitCells = Array.from({ length: 8 }, (_, bitInOctet) => {
        const globalBitIndex = octetIndex * 8 + bitInOctet;

        const bitChar = computed(() => {
          const calc = calculation.get();
          return calc ? (calc.binaryAddress[globalBitIndex] ?? "0") : "0";
        });

        const bitRole = computed(() => {
          const calc = calculation.get();
          if (!calc) return "host";
          return globalBitIndex < calc.networkBitCount ? "network" : "host";
        });

        const isBoundary = computed(() => {
          const calc = calculation.get();
          if (!calc) return false;
          return (
            calc.networkBitCount > 0 &&
            calc.networkBitCount < 32 &&
            globalBitIndex === calc.networkBitCount - 1
          );
        });

        const cellClass = computed(() => {
          const roleClass =
            bitRole.get() === "network" ? "bit-cell is-network" : "bit-cell is-host";
          return isBoundary.get() ? `${roleClass} is-boundary` : roleClass;
        });

        return html.span(
          {
            className: cellClass,
            "data-bit-index": String(globalBitIndex),
            "data-bit-role": bitRole,
          },
          Text(bitChar),
        );
      });

      return html.div(
        { className: "octet-card" },
        html.div(
          { className: "octet-header" },
          html.span({ className: "octet-label" }, `Octet ${octetIndex + 1}`),
          html.code({ className: "octet-decimal" }, Text(octetDecimal)),
        ),
        html.div({ className: "octet-bits" }, bitCells),
      );
    });

    return html.section(
      { className: "panel binary-panel", "aria-labelledby": "binary-heading" },
      html.div(
        { className: "panel-header" },
        html.h2({ id: "binary-heading", className: "panel-title" }, "Binary representation"),
        createCopyButton("binary", "binary representation", dottedBinary),
      ),
      html.div(
        { className: "bit-legend" },
        html.span(
          { className: "legend-item" },
          html.span({ className: "legend-swatch is-network", "aria-hidden": "true" }),
          Text(networkBitCountLabel),
        ),
        html.span(
          { className: "legend-item" },
          html.span({ className: "legend-swatch is-host", "aria-hidden": "true" }),
          Text(hostBitCountLabel),
        ),
      ),
      html.div({ className: "octets-grid" }, octetCards),
      html.p(
        { className: "binary-summary" },
        html.code({ className: "binary-dotted" }, Text(computed(() => dottedBinary.get() ?? "—"))),
      ),
    );
  }

  return html.div(
    { className: "page-shell" },
    html.header(
      { className: "app-header" },
      html.div(
        { className: "brand-row" },
        html.span({ className: "brand-name" }, "outils"),
        html.span({ className: "brand-badge" }, formatBuildLabel()),
      ),
      html.h1({ className: "page-title" }, "IPv4 CIDR Calculator"),
      html.p(
        { className: "page-subtitle" },
        "All calculations run locally in your browser. Inputs are never sent over the network.",
      ),
    ),
    html.main(
      { className: "calculator-main" },
      html.section(
        { className: "panel input-panel", "aria-labelledby": "input-heading" },
        html.h2({ id: "input-heading", className: "sr-only" }, "CIDR input"),
        html.div(
          { className: "input-grid" },
          html.div(
            { className: "field-group" },
            html.label({ htmlFor: "ipv4-input", className: "field-label" }, "IPv4 address"),
            ipField,
            html.p(
              { id: "ipv4-hint", className: "field-hint" },
              "Paste full CIDR (e.g. 10.0.0.1/22) to fill both fields.",
            ),
            html.p({ id: "ipv4-error", className: "field-error", role: "alert" }, Text(ipError)),
          ),
          html.div(
            { className: "field-group prefix-group" },
            html.label({ htmlFor: "prefix-input", className: "field-label" }, "Prefix length"),
            html.div(
              { className: "prefix-input-row" },
              html.span({ className: "prefix-slash", "aria-hidden": "true" }, "/"),
              prefixNumberField,
            ),
            html.p(
              { id: "prefix-error", className: "field-error", role: "alert" },
              Text(prefixError),
            ),
          ),
        ),
        html.div(
          { className: "slider-row" },
          html.div(
            { className: "slider-labels" },
            html.span({ className: "slider-bound" }, "/0"),
            html.span({ className: "slider-bound" }, "/8"),
            html.span({ className: "slider-bound" }, "/16"),
            html.span({ className: "slider-bound" }, "/24"),
            html.span({ className: "slider-bound" }, "/32"),
          ),
          prefixSlider,
        ),
        html.div(
          { className: "presets-row", role: "group", "aria-label": "Common prefix lengths" },
          COMMON_PREFIXES.map((prefix) =>
            html.button(
              {
                type: "button",
                className: computed(() =>
                  activePrefix.get() === prefix ? "preset-btn is-active" : "preset-btn",
                ),
                "aria-pressed": computed(() => (activePrefix.get() === prefix ? "true" : "false")),
                onclick: () => setPrefixValue(prefix),
              },
              `/${prefix}`,
            ),
          ),
        ),
      ),
      When(hasValidCalculation, () =>
        html.div(
          { className: "results-stack" },
          When(hasSpecialSemanticsNote, () =>
            html.p({ className: "semantics-note", role: "status" }, Text(specialSemanticsNote)),
          ),
          When(hasCopyError, () =>
            html.p({ className: "copy-error-note", role: "alert" }, Text(copyError)),
          ),
          html.section(
            { className: "panel results-panel", "aria-labelledby": "results-heading" },
            html.h2({ id: "results-heading", className: "panel-title" }, "Subnet details"),
            html.dl(
              { className: "results-list" },
              resultRows.map((row) => createResultRow(row)),
            ),
          ),
          BitVisualizer(),
        ),
      ),
      html.div(
        { className: "sr-only", role: "status", "aria-live": "polite" },
        Text(copyAnnouncement),
      ),
    ),
  );
}
