import { html, list, onCleanup } from "chico";
import { formatBuildLabel } from "../build-info.js";
import { CidrCalculator } from "./cidr-calculator.js";
import { CronInterpreter } from "./cron-interpreter.js";
import { Encoder } from "./encoder.js";
import { Home } from "./home.js";
import { JsonInspector } from "./json-inspector.js";
import { JwtInspector } from "./jwt-inspector.js";
import { LazyView } from "./lazy-view.js";
import { keepInView } from "./nav-scroll.js";
import { type AppRouter, type Page, TOOLS, type ToolId } from "./router.js";
import { TextDiff } from "./text-diff.js";
import { focusMainField, type View } from "./view.js";

const TOOL_VIEWS: Record<ToolId, () => View> = {
  cidr: CidrCalculator,
  json: JsonInspector,
  cron: CronInterpreter,
  jwt: JwtInspector,
  diff: TextDiff,
  encode: Encoder,
  // The YAML library is as large as the rest of the app.
  yaml: () => LazyView(async () => (await import("./yaml-converter.js")).YamlConverter),
};

export function App(router: AppRouter): View {
  function onNavClick(page: Page): (event: MouseEvent) => void {
    return (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
        return;
      }
      event.preventDefault();
      router.navigate(page);
    };
  }

  const links = TOOLS.map((tool) => ({
    id: tool.id,
    node: html.a({ href: tool.path, onclick: onNavClick(tool.id) }, tool.label),
  }));
  const nav = html.nav(
    { className: "tool-nav", "aria-label": "Utilities" },
    links.map((link) => link.node),
  );
  const revealCurrent = keepInView(nav, () => nav.querySelector("[aria-current]"));
  const main = html.main();
  const node = html.div(
    { className: "page-shell" },
    html.header(
      { className: "site-header" },
      html.a({ href: "/", className: "brand-link", onclick: onNavClick("home") }, "outils"),
      nav,
      html.p(
        { className: "site-note" },
        "Runs locally, nothing is sent",
        html.span({ className: "build-label" }, formatBuildLabel()),
      ),
    ),
    main,
  );

  function render(): void {
    for (const link of links) {
      const isActive = link.id === router.page;
      link.node.className = isActive ? "tool-nav-link is-active" : "tool-nav-link";
      if (isActive) link.node.setAttribute("aria-current", "page");
      else link.node.removeAttribute("aria-current");
    }
    revealCurrent();
    // One row, keyed by page: staying on a tool keeps its view, leaving it cleans it up.
    list(main, [router.page], {
      key: (page) => page,
      create: (page) => (page === "home" ? { node: Home(onNavClick) } : TOOL_VIEWS[page]()),
      update: () => {}, // Each tool renders itself; nothing here changes what it shows.
    });
  }

  const stopListening = router.onChange(() => {
    render();
    focusMainField(main);
  });
  onCleanup(node, stopListening);
  render();
  return { node, render };
}
