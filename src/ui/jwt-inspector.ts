import { computed, dom, html, signal, Text, When } from "chico";
import {
  type DecodedJwt,
  decodeJwt,
  encodeBytesToBase64Url,
  encodeUtf8ToBase64Url,
  type JwtRegisteredClaim,
  type JwtTimeStatus,
  type JwtWarning,
} from "../jwt/index.js";
import { copyToClipboard } from "./clipboard.js";

const SAMPLE_SIGNATURE_BYTES = new Uint8Array([
  0x4f, 0x91, 0xc3, 0x2a, 0x7b, 0x18, 0xe4, 0x55, 0x90, 0x3d, 0x62, 0xab, 0x11, 0xef, 0x08, 0x74,
  0xcd, 0x26, 0x83, 0x5e, 0xa9, 0x41, 0xf0, 0x1c, 0x6b, 0xd7, 0x32, 0x88, 0x15, 0xbe, 0x9a, 0x47,
]);

function createSampleJwt(nowMs: number = Date.now()): string {
  const nowSec = Math.floor(nowMs / 1000);
  const iat = nowSec - 300;
  const exp = nowSec + 3300;
  const headerJson = '{"alg":"HS256","typ":"JWT","kid":"outils-sample-key-1"}';
  const payloadJson =
    `{"iss":"https://auth.example.test","sub":"user-42","aud":["https://api.example.test","outils"],` +
    `"iat":${iat},"nbf":${iat},"exp":${exp},"jti":"tok_9f8e7d6c5b4a","role":"engineer","account_id":9007199254740993}`;

  return `${encodeUtf8ToBase64Url(headerJson)}.${encodeUtf8ToBase64Url(payloadJson)}.${encodeBytesToBase64Url(SAMPLE_SIGNATURE_BYTES)}`;
}

function formatLocalDateTime(epochMs: number): string {
  return new Date(epochMs).toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  });
}

function timeStatusBadgeMeta(status: JwtTimeStatus): { label: string; className: string } {
  switch (status) {
    case "valid":
      return { label: "Active", className: "jwt-badge is-success" };
    case "expired":
      return { label: "Expired", className: "jwt-badge is-danger" };
    case "not-yet-valid":
      return { label: "Not yet valid", className: "jwt-badge is-warning" };
    case "no-time-claims":
      return { label: "No expiry", className: "jwt-badge is-neutral" };
  }
}

function warningBadgeLabel(warning: JwtWarning): string | null {
  switch (warning.code) {
    case "alg-none":
      return "alg: none (unsecured)";
    case "empty-signature":
      return "Empty signature";
    case "bearer-stripped":
      return "Bearer prefix stripped";
    case "signature-not-verified":
      return null;
  }
}

export function JwtInspector(): HTMLElement {
  const rawInput = signal("");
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

  async function handleCopy(key: string, label: string, value: string): Promise<void> {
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
      copyAnnouncement.set(`Copied ${label}`);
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
    value: string,
    disabled = false,
  ): HTMLButtonElement {
    const isCopied = computed(() => copiedKey.get() === key);
    const buttonText = computed(() => (isCopied.get() ? "Copied" : "Copy"));
    const buttonClass = computed(() => (isCopied.get() ? "copy-btn is-copied" : "copy-btn"));

    return html.button(
      {
        type: "button",
        className: buttonClass,
        disabled,
        "aria-label": `Copy ${label}`,
        onclick: () => {
          void handleCopy(key, label, value);
        },
      },
      Text(buttonText),
    );
  }

  const decoded = computed(() => decodeJwt(rawInput.get()));

  const errorMessage = computed(() => {
    const result = decoded.get();
    if (result.ok || result.error.kind === "empty") return "";
    return result.error.message;
  });

  const hasError = computed(() => errorMessage.get().length > 0);
  const hasCopyError = computed(() => copyError.get().length > 0);
  const isEmptyInput = computed(() => rawInput.get().length === 0);

  const textarea = html.textarea({
    id: "jwt-input",
    className: computed(() => (hasError.get() ? "jwt-textarea is-invalid" : "jwt-textarea")),
    value: rawInput.get(),
    rows: 4,
    spellcheck: false,
    autocomplete: "off",
    placeholder: "Paste a JWT (header.payload.signature) or Bearer <token>…",
    "aria-invalid": computed(() => (hasError.get() ? "true" : "false")),
    "aria-describedby": "jwt-error",
    oninput: (event: Event) => {
      const target = event.currentTarget as HTMLTextAreaElement;
      clearCopyState();
      rawInput.set(target.value);
    },
  });

  function replaceInput(nextValue: string): void {
    clearCopyState();
    rawInput.set(nextValue);
    textarea.value = nextValue;
  }

  function renderStatusBar(jwt: DecodedJwt): HTMLElement {
    const alg = jwt.header.metadata.alg;
    const isAlgNone = alg?.toLowerCase() === "none";
    const algBadgeClass = isAlgNone ? "jwt-badge is-danger" : "jwt-badge is-accent";
    const algBadgeText = alg ? `alg: ${alg}` : "alg: missing";
    const timeBadge = timeStatusBadgeMeta(jwt.claims.timeStatus);

    const extraBadges = jwt.warnings
      .map((warning) => {
        const label = warningBadgeLabel(warning);
        if (!label) return null;
        const severityClass =
          warning.severity === "danger"
            ? "is-danger"
            : warning.severity === "warning"
              ? "is-warning"
              : "is-info";
        return html.span(
          { className: `jwt-badge ${severityClass}`, "data-warning": warning.code },
          label,
        );
      })
      .filter((el): el is HTMLElement => el !== null);

    const alertWarnings = jwt.warnings.filter(
      (warning) => warning.code === "alg-none" || warning.code === "empty-signature",
    );

    return html.div(
      { className: "jwt-status-stack" },
      html.div(
        { className: "jwt-status-bar", role: "region", "aria-label": "Token status" },
        html.span({ className: algBadgeClass, "data-badge": "alg" }, algBadgeText),
        html.span({ className: timeBadge.className, "data-badge": "time" }, timeBadge.label),
        html.span(
          { className: "jwt-badge is-unverified", "data-badge": "unverified" },
          "Signature not verified",
        ),
        ...extraBadges,
      ),
      ...alertWarnings.map((warning) =>
        html.p(
          {
            className:
              warning.severity === "danger"
                ? "jwt-warning-banner is-danger"
                : "jwt-warning-banner is-warning",
            role: "alert",
          },
          warning.message,
        ),
      ),
    );
  }

  function renderSegmentsBreakdown(jwt: DecodedJwt): HTMLElement {
    const { header, payload, signature } = jwt.segments;
    return html.section(
      { className: "panel jwt-segments-panel", "aria-labelledby": "jwt-segments-heading" },
      html.div(
        { className: "panel-header" },
        html.h2({ id: "jwt-segments-heading", className: "panel-title" }, "Encoded segments"),
        html.div(
          { className: "jwt-segment-legend" },
          html.span(
            { className: "legend-item" },
            html.span({ className: "jwt-swatch is-header", "aria-hidden": "true" }),
            `Header (${header.length} chars)`,
          ),
          html.span(
            { className: "legend-item" },
            html.span({ className: "jwt-swatch is-payload", "aria-hidden": "true" }),
            `Payload (${payload.length} chars)`,
          ),
          html.span(
            { className: "legend-item" },
            html.span({ className: "jwt-swatch is-signature", "aria-hidden": "true" }),
            `Signature (${signature.length} chars)`,
          ),
        ),
      ),
      html.div(
        { className: "jwt-segments-code", "aria-label": "Color-coded JWT segments" },
        html.span({ className: "jwt-seg is-header", "data-segment": "header" }, header),
        html.span({ className: "jwt-seg-dot", "aria-hidden": "true" }, "."),
        html.span({ className: "jwt-seg is-payload", "data-segment": "payload" }, payload),
        html.span({ className: "jwt-seg-dot", "aria-hidden": "true" }, "."),
        signature.length > 0
          ? html.span({ className: "jwt-seg is-signature", "data-segment": "signature" }, signature)
          : html.span(
              { className: "jwt-seg is-signature is-empty", "data-segment": "signature" },
              "(empty)",
            ),
      ),
    );
  }

  function renderClaimRow(claim: JwtRegisteredClaim): HTMLElement {
    const valueCell = claim.time
      ? html.td(
          { className: "jwt-claim-value" },
          html.div(
            { className: "jwt-time-primary" },
            html.code({ className: "jwt-mono" }, claim.time.utcIso),
            html.span({ className: "jwt-time-relative" }, claim.time.relative),
          ),
          html.div(
            { className: "jwt-time-secondary" },
            `Local: ${formatLocalDateTime(claim.time.epochMs)} · Unix: ${claim.time.rawSeconds}`,
          ),
        )
      : html.td(
          { className: "jwt-claim-value" },
          html.code({ className: "jwt-mono" }, claim.displayValue),
        );

    return html.tr(
      { "data-claim": claim.key },
      html.td({ className: "jwt-claim-key" }, html.code({ className: "jwt-mono" }, claim.key)),
      html.td(
        { className: "jwt-claim-meta" },
        html.span({ className: "jwt-claim-label" }, claim.label),
        html.span({ className: "jwt-claim-desc" }, claim.description),
      ),
      valueCell,
    );
  }

  function renderClaimsPanel(jwt: DecodedJwt): HTMLElement {
    const { registered } = jwt.claims;

    return html.section(
      { className: "panel jwt-claims-panel", "aria-labelledby": "jwt-claims-heading" },
      html.h2({ id: "jwt-claims-heading", className: "panel-title" }, "Standard claims (RFC 7519)"),
      registered.length === 0
        ? html.p({ className: "jwt-empty-note" }, "No standard registered claims in this payload.")
        : html.div(
            { className: "jwt-table-wrap" },
            html.table(
              { className: "jwt-claims-table" },
              html.thead(
                html.tr(
                  html.th({ scope: "col" }, "Claim"),
                  html.th({ scope: "col" }, "Description"),
                  html.th({ scope: "col" }, "Value"),
                ),
              ),
              html.tbody(...registered.map((claim) => renderClaimRow(claim))),
            ),
          ),
    );
  }

  function renderHeaderMetadataLine(jwt: DecodedJwt): HTMLElement | null {
    const { alg, algDescription, typ, kid } = jwt.header.metadata;
    const parts: string[] = [];
    if (alg && algDescription) parts.push(`${alg} (${algDescription})`);
    if (typ) parts.push(`typ: ${typ}`);
    if (kid) parts.push(`kid: ${kid}`);
    if (parts.length === 0) return null;
    return html.p({ className: "jwt-panel-meta" }, parts.join(" · "));
  }

  function renderJsonPanels(jwt: DecodedJwt): HTMLElement {
    return html.div(
      { className: "jwt-json-grid" },
      html.section(
        { className: "panel jwt-json-panel", "aria-labelledby": "jwt-header-heading" },
        html.div(
          { className: "panel-header" },
          html.h2({ id: "jwt-header-heading", className: "panel-title" }, "Header"),
          createCopyButton("header", "header JSON", jwt.header.formattedJson),
        ),
        renderHeaderMetadataLine(jwt),
        html.pre(
          { className: "jwt-code-block", "data-panel": "header-json" },
          html.code({}, jwt.header.formattedJson),
        ),
      ),
      html.section(
        { className: "panel jwt-json-panel", "aria-labelledby": "jwt-payload-heading" },
        html.div(
          { className: "panel-header" },
          html.h2({ id: "jwt-payload-heading", className: "panel-title" }, "Payload"),
          createCopyButton("payload", "payload JSON", jwt.payload.formattedJson),
        ),
        html.pre(
          { className: "jwt-code-block", "data-panel": "payload-json" },
          html.code({}, jwt.payload.formattedJson),
        ),
      ),
    );
  }

  function renderSignaturePanel(jwt: DecodedJwt): HTMLElement {
    const { raw, byteLength, hex, isEmpty } = jwt.signature;
    const byteLabel = byteLength === 1 ? "1 byte" : `${byteLength} bytes`;

    return html.section(
      { className: "panel jwt-signature-panel", "aria-labelledby": "jwt-signature-heading" },
      html.div(
        { className: "panel-header" },
        html.div(
          { className: "jwt-signature-title-group" },
          html.h2({ id: "jwt-signature-heading", className: "panel-title" }, "Signature"),
          html.span({ className: "jwt-signature-bytes" }, byteLabel),
        ),
        html.div(
          { className: "button-group" },
          createCopyButton("sig-raw", "signature Base64URL", raw, isEmpty),
          html.button(
            {
              type: "button",
              className: computed(() =>
                copiedKey.get() === "sig-hex" ? "copy-btn is-copied" : "copy-btn",
              ),
              disabled: isEmpty,
              "aria-label": "Copy signature hex",
              onclick: () => {
                void handleCopy("sig-hex", "signature hex", hex);
              },
            },
            Text(computed(() => (copiedKey.get() === "sig-hex" ? "Copied" : "Copy hex"))),
          ),
        ),
      ),
      html.p(
        { className: "jwt-panel-meta" },
        "Signature verification is not performed. Inspecting a token does not validate its authenticity.",
      ),
      html.dl(
        { className: "jwt-sig-list" },
        html.div(
          { className: "jwt-sig-row" },
          html.dt({ className: "result-label" }, "Base64URL"),
          html.dd(
            { className: "jwt-sig-value" },
            html.code({ className: "jwt-mono", "data-field": "sig-raw" }, isEmpty ? "—" : raw),
          ),
        ),
        html.div(
          { className: "jwt-sig-row" },
          html.dt({ className: "result-label" }, "Hex (lowercase)"),
          html.dd(
            { className: "jwt-sig-value" },
            html.code({ className: "jwt-mono", "data-field": "sig-hex" }, isEmpty ? "—" : hex),
          ),
        ),
      ),
    );
  }

  function renderResults(jwt: DecodedJwt): HTMLElement {
    return html.div(
      { className: "results-stack" },
      renderStatusBar(jwt),
      renderSegmentsBreakdown(jwt),
      renderClaimsPanel(jwt),
      renderJsonPanels(jwt),
      renderSignaturePanel(jwt),
    );
  }

  const resultsHost = html.div({ className: "jwt-results-host" });
  let mountedResults: Node | Node[] | null = null;

  function syncResults(): void {
    const result = decoded.get();
    if (mountedResults) {
      dom.unmount(mountedResults);
      mountedResults = null;
    }
    if (!result.ok) return;
    mountedResults = dom.mount(resultsHost, renderResults(result.value));
  }

  syncResults();
  decoded.subscribe(syncResults);

  return html.div(
    { className: "tool-view" },
    html.div(
      { className: "tool-header" },
      html.h1({ className: "page-title" }, "JWT Inspector"),
      html.p(
        { className: "page-subtitle" },
        "Decoded locally in your browser. Nothing is transmitted or stored.",
      ),
    ),
    html.div(
      { className: "results-stack" },
      html.section(
        { className: "panel jwt-input-panel", "aria-labelledby": "jwt-input-heading" },
        html.div(
          { className: "panel-header" },
          html.label(
            { htmlFor: "jwt-input", id: "jwt-input-heading", className: "panel-title" },
            "JWT token",
          ),
          html.div(
            { className: "button-group" },
            html.button(
              {
                type: "button",
                className: "tool-btn",
                onclick: () => replaceInput(createSampleJwt()),
              },
              "Load sample",
            ),
            html.button(
              {
                type: "button",
                className: "tool-btn",
                disabled: isEmptyInput,
                onclick: () => replaceInput(""),
              },
              "Clear",
            ),
          ),
        ),
        textarea,
        When(hasError, () =>
          html.p(
            { id: "jwt-error", className: "jwt-error-banner", role: "alert" },
            Text(errorMessage),
          ),
        ),
      ),
      When(hasCopyError, () =>
        html.p({ className: "copy-error-note", role: "alert" }, Text(copyError)),
      ),
      resultsHost,
      html.div(
        { className: "sr-only", role: "status", "aria-live": "polite" },
        Text(copyAnnouncement),
      ),
    ),
  );
}
