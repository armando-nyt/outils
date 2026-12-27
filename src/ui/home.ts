import { html } from "chico";
import { TOOLS, type ToolId } from "./router.js";

type Part = { text: string; label?: string; tone?: "a" | "b" | "c" | "d" };

/** An example of what each tool reads, with its parts labelled. */
const SPECIMENS: Record<ToolId, { spaced?: boolean; parts: readonly Part[] }> = {
  jwt: {
    parts: [
      { text: "eyJhbGci", label: "header", tone: "a" },
      { text: "." },
      { text: "eyJzdWIi", label: "payload", tone: "b" },
      { text: "." },
      { text: "T5HDKnsY", label: "signature", tone: "c" },
    ],
  },
  cron: {
    spaced: true,
    parts: [
      { text: "30", label: "minute", tone: "b" },
      { text: "9", label: "hour", tone: "c" },
      { text: "*", label: "day" },
      { text: "*", label: "month" },
      { text: "1-5", label: "weekday", tone: "a" },
    ],
  },
  json: {
    parts: [
      { text: "{ " },
      { text: '"port"', label: "key", tone: "a" },
      { text: ": " },
      { text: "443", label: "number", tone: "c" },
      { text: " }" },
    ],
  },
  yaml: {
    parts: [
      { text: "port: 443", label: "YAML", tone: "b" },
      { text: " = " },
      { text: '{"port": 443}', label: "JSON", tone: "d" },
    ],
  },
  diff: {
    parts: [
      { text: "retries: " },
      { text: "-3", label: "removed", tone: "a" },
      { text: " " },
      { text: "+5", label: "added", tone: "d" },
    ],
  },
  encode: {
    parts: [
      { text: "hi!", label: "text", tone: "b" },
      { text: " = " },
      { text: "aGkh", label: "Base64", tone: "d" },
    ],
  },
  cidr: {
    parts: [
      { text: "10.20.0.0", label: "network", tone: "b" },
      { text: "/22", label: "1,022 hosts", tone: "a" },
    ],
  },
};

/** The home page: every tool, shown by an example of what it reads. */
export function Home(onOpen: (toolId: ToolId) => (event: MouseEvent) => void): HTMLElement {
  return html.div(
    { className: "home" },
    html.h1({ className: "sr-only" }, "outils"),
    TOOLS.map((tool) => {
      const { spaced, parts } = SPECIMENS[tool.id];
      return html.a(
        { href: tool.path, className: "home-tool", onclick: onOpen(tool.id) },
        html.span(
          { className: spaced ? "specimen is-spaced" : "specimen", "aria-hidden": true },
          parts.map(({ text, label = "", tone }) =>
            html.span(
              { className: "specimen-part" },
              html.span({ className: tone ? `specimen-text is-${tone}` : "specimen-text" }, text),
              html.span({ className: "specimen-label" }, label),
            ),
          ),
        ),
        html.span(
          { className: "home-tool-about" },
          html.strong(tool.label),
          " ",
          html.span(tool.summary),
        ),
      );
    }),
  );
}
