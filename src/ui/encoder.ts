import { html, onCleanup } from "chico";
import {
  bytesToHex,
  decode,
  encodeBytes,
  encodeText,
  encodeUtf8,
  type Format,
  suggestFormat,
} from "../encoding/index.js";
import { createCopier } from "./copy.js";
import { setText, setValue, type View } from "./view.js";

const FORMATS: ReadonlyArray<{ id: Format; label: string }> = [
  { id: "base64", label: "Base64" },
  { id: "base64url", label: "Base64URL" },
  { id: "url", label: "URL" },
  { id: "hex", label: "Hex" },
];

/**
 * The limit is on the bytes, not on what is typed, so that whatever one side
 * gives, the other can take back. Drawing the text takes longer than converting it.
 */
const MAX_BYTES = 1_000_000;
/** Room for "%XX" for every byte, and some line breaks. Longer text is not even read. */
const MAX_ENCODED_LENGTH = 4_000_000;
const TOO_LARGE = `Too large to convert here. The limit is ${MAX_BYTES.toLocaleString("en")} bytes of text.`;

const SAMPLE = "Olá! ¿Un café? ☕\nname=Zoë & friends 👋";

type Side = "plain" | "encoded";

const getLabel = (format: Format) => FORMATS.find(({ id }) => id === format)?.label ?? "";

export function Encoder(): View {
  let format: Format = "base64";
  const texts = { plain: "", encoded: "" };
  const errors = { plain: "", encoded: "" };
  /** Decoded bytes that are not text. They are shown as hex. */
  let binary: Uint8Array | null = null;
  let binaryHex = "";
  let suggestion: Format | null = null;
  let hasPlus = false;
  const copier = createCopier(render);

  function reset(): void {
    copier.clear();
    Object.assign(texts, { plain: "", encoded: "" });
    Object.assign(errors, { plain: "", encoded: "" });
    binary = null;
    binaryHex = "";
    suggestion = null;
    hasPlus = false;
  }

  function setPlain(text: string): void {
    reset();
    texts.plain = text;
    if (text.length > MAX_BYTES || encodeUtf8(text).length > MAX_BYTES) {
      errors.plain = TOO_LARGE;
    } else {
      const result = encodeText(text, format);
      if (result.ok) texts.encoded = result.value;
      else errors.plain = result.error;
    }
    render();
  }

  function setEncoded(text: string): void {
    reset();
    texts.encoded = text;
    if (text.length > MAX_ENCODED_LENGTH) {
      errors.encoded = TOO_LARGE;
    } else {
      const result = decode(text, format);
      if (!result.ok) {
        errors.encoded = result.error;
      } else if (result.value.bytes.length > MAX_BYTES) {
        errors.encoded = TOO_LARGE;
      } else if (result.value.text === null) {
        binary = result.value.bytes;
        binaryHex = bytesToHex(binary);
      } else {
        texts.plain = result.value.text;
      }
      hasPlus = !errors.encoded && format === "url" && text.includes("+");
      suggestion = suggestFormat(text, format);
    }
    render();
  }

  function changeFormat(next: Format): void {
    if (next === format) return;
    const isSuggested = next === suggestion;
    format = next;
    if (errors.encoded || isSuggested) {
      // Nothing to encode again, or most likely pasted in this format: read it the new way.
      setEncoded(texts.encoded);
    } else if (binary) {
      copier.clear();
      texts.encoded = encodeBytes(binary, format);
      suggestion = null;
      hasPlus = false;
      render();
    } else {
      setPlain(texts.plain);
    }
  }

  function Field(side: Side, onInput: (text: string) => void) {
    const label = html.label({ htmlFor: `encode-${side}`, className: "field-label" });
    const error = html.p({ id: `encode-${side}-error`, className: "field-error", role: "alert" });
    const note = html.p({ id: `encode-${side}-note`, className: "field-hint", role: "status" });
    const input = html.textarea({
      id: `encode-${side}`,
      className: "text-input",
      "data-main-field": side === "plain" ? "" : undefined,
      "aria-describedby": `${error.id} ${note.id}`,
      rows: 7,
      spellcheck: false,
      autocomplete: "off",
      autocapitalize: "off",
      oninput: () => onInput(input.value),
    });
    return {
      label,
      input,
      error,
      note,
      render(): void {
        const isInvalid = errors[side] !== "";
        setValue(input, texts[side]);
        input.className = `text-input encode-textarea is-${side}${isInvalid ? " is-invalid" : ""}`;
        input.setAttribute("aria-invalid", String(isInvalid));
        setText(error, errors[side]);
      },
    };
  }

  const plain = Field("plain", setPlain);
  const encoded = Field("encoded", setEncoded);
  setText(plain.label, "Plain text");
  plain.input.placeholder = "Type or paste text to encode…";

  const copyPlain = copier.Button({
    key: "plain",
    label: "plain text",
    value: () => texts.plain,
  });
  const copyEncoded = copier.Button({
    key: "encoded",
    label: "encoded text",
    value: () => texts.encoded,
  });
  const copyHex = copier.Button({
    key: "hex",
    label: "bytes as hex",
    text: "Copy hex",
    value: () => binaryHex,
  });

  const hexOutput = html.textarea({
    className: "text-input encode-textarea is-encoded",
    "aria-label": "Decoded bytes as hex",
    readOnly: true,
    rows: 3,
  });
  const hexPanel = html.div({ className: "encode-hex" }, hexOutput, copyHex.node);

  const formatButtons = FORMATS.map(({ id, label }) => ({
    id,
    node: html.button({ type: "button", onclick: () => changeFormat(id) }, label),
  }));
  const suggestButton = html.button({
    type: "button",
    className: "tool-btn encode-suggestion",
    onclick: () => {
      if (!suggestion) return;
      changeFormat(suggestion);
      // This button is gone now, so keep the keyboard near where it was.
      formatButtons.find(({ id }) => id === format)?.node.focus({ preventScroll: true });
    },
  });
  const clearButton = html.button(
    {
      type: "button",
      className: "tool-btn",
      onclick: () => {
        reset();
        render();
      },
    },
    "Clear",
  );
  const copyError = html.p({ className: "copy-error-note field-error", role: "alert" });
  const liveStatus = html.div({ className: "sr-only", role: "status", "aria-live": "polite" });

  function describePlain(): string {
    if (binary) {
      const count = binary.length;
      return `${count === 1 ? "This byte is" : `These ${count.toLocaleString("en")} bytes are`} not UTF-8 text. Shown as hex:`;
    }
    if (texts.plain.includes("\r")) {
      return "This text has carriage returns (CR). Copy keeps them, but editing the text here changes them to plain line breaks.";
    }
    return "";
  }

  function describeEncoded(): string {
    const notes: string[] = [];
    if (hasPlus) {
      notes.push(
        "“+” was read as a plus sign. In form data and query strings it can mean a space.",
      );
    }
    if (suggestion) notes.push(`This looks like it could be ${getLabel(suggestion)}.`);
    return notes.join(" ");
  }

  function render(): void {
    for (const { id, node } of formatButtons) {
      node.className = id === format ? "tool-btn is-active" : "tool-btn";
      node.setAttribute("aria-pressed", String(id === format));
    }
    plain.render();
    encoded.render();
    setText(plain.note, describePlain());
    setText(encoded.note, describeEncoded());
    setText(encoded.label, getLabel(format));
    encoded.input.placeholder = `Or paste ${getLabel(format)} to decode…`;

    hexPanel.hidden = !binary;
    setValue(hexOutput, binaryHex);
    suggestButton.hidden = !suggestion;
    setText(suggestButton, suggestion ? `Read as ${getLabel(suggestion)}` : "");
    clearButton.disabled = !texts.plain && !texts.encoded;

    copyPlain.render();
    copyEncoded.render();
    copyHex.render();
    setText(copyError, copier.error);
    setText(liveStatus, copier.announcement);
  }

  const node = html.div(
    { className: "tool-view" },
    html.h1({ className: "sr-only" }, "Encode and Decode"),
    html.div(
      { className: "tool-main" },
      html.section(
        { className: "hero", "aria-label": "Text to convert" },
        html.div(
          { className: "toggle-group encode-formats", role: "group", "aria-label": "Format" },
          formatButtons.map((button) => button.node),
        ),
        html.div(
          { className: "encode-sides" },
          html.div(
            { className: "encode-side is-plain" },
            html.div({ className: "panel-header" }, plain.label, copyPlain.node),
            plain.input,
            plain.error,
            plain.note,
            hexPanel,
          ),
          html.div(
            { className: "encode-side is-encoded" },
            html.div({ className: "panel-header" }, encoded.label, copyEncoded.node),
            encoded.input,
            encoded.error,
            encoded.note,
            suggestButton,
          ),
        ),
        html.div(
          { className: "button-group encode-actions" },
          clearButton,
          html.button(
            { type: "button", className: "tool-btn", onclick: () => setPlain(SAMPLE) },
            "Load sample",
          ),
        ),
        copyError,
      ),
      liveStatus,
    ),
  );
  onCleanup(node, () => copier.clear());
  render();
  return { node, render };
}
