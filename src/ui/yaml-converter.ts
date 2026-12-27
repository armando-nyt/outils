import { html, onCleanup } from "chico";
import { jsonToYaml, yamlToJson } from "../yaml/index.js";
import { ConvertField } from "./convert-field.js";
import { createCopier } from "./copy.js";
import { setText, type View } from "./view.js";

/**
 * The limit for both sides, so that whatever one side gives, the other can take
 * back. Text of this size takes most of a second to convert.
 */
const MAX_LENGTH = 500_000;
const LIMIT = `The limit is ${MAX_LENGTH.toLocaleString("en")} characters.`;

const SAMPLE = `# A service, and a worker that shares its settings
service: &defaults
  image: ghcr.io/example/app:1.4
  restart: always
  ports:
    - "8080:80"
  account: 12345678901234567890

worker:
  <<: *defaults
  restart: "no"
  ports: []
  command: |
    echo "starting"
    run-worker --queue mail
`;

type Side = "yaml" | "json";

const CONVERTERS = { yaml: yamlToJson, json: jsonToYaml };

export function YamlConverter(): View {
  const texts = { yaml: "", json: "" };
  const errors = { yaml: "", json: "" };
  const notes = { yaml: "", json: "" };
  const copier = createCopier(render);

  /** Takes the text of one side and writes the other. */
  function setSide(side: Side, text: string): void {
    copier.clear();
    for (const state of [texts, errors, notes]) Object.assign(state, { yaml: "", json: "" });
    texts[side] = text;
    if (text.length > MAX_LENGTH) {
      errors[side] = `Too large to convert here. ${LIMIT}`;
    } else if (text.trim()) {
      const result = CONVERTERS[side](text, { maxLength: MAX_LENGTH });
      if (result.ok) {
        texts[side === "yaml" ? "json" : "yaml"] = result.value.text;
        notes[side] = result.value.notes.join("\n");
      } else {
        errors[side] = result.error;
      }
    }
    render();
  }

  const yaml = ConvertField({
    id: "yaml-yaml",
    className: "yaml-textarea",
    rows: 20,
    isMain: true,
    onInput: (text) => setSide("yaml", text),
  });
  const json = ConvertField({
    id: "yaml-json",
    className: "yaml-textarea",
    rows: 20,
    onInput: (text) => setSide("json", text),
  });
  setText(yaml.label, "YAML");
  setText(json.label, "JSON");
  yaml.input.placeholder = "Type or paste YAML to convert…";
  json.input.placeholder = "Or paste JSON to convert…";

  const copyYaml = copier.Button({ key: "yaml", label: "YAML", value: () => texts.yaml });
  const copyJson = copier.Button({ key: "json", label: "JSON", value: () => texts.json });
  const clearButton = html.button(
    { type: "button", className: "tool-btn", onclick: () => setSide("yaml", "") },
    "Clear",
  );
  const copyError = html.p({ className: "copy-error-note field-error", role: "alert" });
  const liveStatus = html.div({ className: "sr-only", role: "status", "aria-live": "polite" });

  function render(): void {
    yaml.render({ text: texts.yaml, error: errors.yaml, note: notes.yaml });
    json.render({ text: texts.json, error: errors.json, note: notes.json });
    clearButton.disabled = !texts.yaml && !texts.json;
    copyYaml.render();
    copyJson.render();
    setText(copyError, copier.error);
    setText(liveStatus, copier.announcement);
  }

  const node = html.div(
    { className: "tool-view" },
    html.h1({ className: "sr-only" }, "YAML and JSON Converter"),
    html.div(
      { className: "tool-main" },
      html.section(
        { className: "hero", "aria-label": "Text to convert" },
        html.div(
          { className: "convert-sides" },
          html.div(
            { className: "convert-side is-first" },
            html.div({ className: "panel-header" }, yaml.label, copyYaml.node),
            yaml.input,
            yaml.error,
            yaml.note,
          ),
          html.div(
            { className: "convert-side is-second" },
            html.div({ className: "panel-header" }, json.label, copyJson.node),
            json.input,
            json.error,
            json.note,
          ),
        ),
        html.div(
          { className: "button-group convert-actions" },
          clearButton,
          html.button(
            { type: "button", className: "tool-btn", onclick: () => setSide("yaml", SAMPLE) },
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
