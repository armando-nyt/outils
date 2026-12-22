import { html, list, onCleanup } from "chico";
import { formatBuildLabel } from "../build-info.js";
import { CidrCalculator } from "./cidr-calculator.js";
import { CronInterpreter } from "./cron-interpreter.js";
import { JsonInspector } from "./json-inspector.js";
import { JwtInspector } from "./jwt-inspector.js";
import { type AppRouter, TOOLS, type ToolId } from "./router.js";
import type { View } from "./view.js";

const TOOL_VIEWS: Record<ToolId, () => View> = {
  cidr: CidrCalculator,
  json: JsonInspector,
  cron: CronInterpreter,
  jwt: JwtInspector,
};

export function App(router: AppRouter): View {
  function onNavClick(toolId: ToolId): (event: MouseEvent) => void {
    return (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
        return;
      }
      event.preventDefault();
      router.navigate(toolId);
    };
  }

  const links = TOOLS.map((tool) => ({
    id: tool.id,
    node: html.a({ href: tool.path, onclick: onNavClick(tool.id) }, tool.label),
  }));
  const main = html.main();
  const node = html.div(
    { className: "page-shell" },
    html.header(
      { className: "site-header" },
      html.div(
        { className: "site-header-top" },
        html.div(
          { className: "brand-row" },
          html.a(
            { href: "/cidr", className: "brand-link", onclick: onNavClick("cidr") },
            html.span({ className: "brand-name" }, "outils"),
          ),
          html.span({ className: "brand-badge" }, formatBuildLabel()),
        ),
        html.nav(
          { className: "tool-nav", "aria-label": "Utilities" },
          links.map((link) => link.node),
        ),
      ),
    ),
    main,
  );

  function render(): void {
    for (const link of links) {
      const isActive = link.id === router.activeTool;
      link.node.className = isActive ? "tool-nav-link is-active" : "tool-nav-link";
      if (isActive) link.node.setAttribute("aria-current", "page");
      else link.node.removeAttribute("aria-current");
    }
    // One row, keyed by tool: staying on a tool keeps its view, leaving it cleans it up.
    list(main, [router.activeTool], {
      key: (toolId) => toolId,
      create: (toolId) => TOOL_VIEWS[toolId](),
      update: () => {}, // Each tool renders itself; nothing here changes what it shows.
    });
  }

  onCleanup(node, router.onChange(render));
  render();
  return { node, render };
}
