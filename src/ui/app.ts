import { computed, html, When } from "chico";
import { formatBuildLabel } from "../build-info.js";
import { CidrCalculator } from "./cidr-calculator.js";
import { JsonInspector } from "./json-inspector.js";
import { type AppRouter, TOOLS } from "./router.js";

export function App(router: AppRouter): HTMLElement {
  const isCidr = computed(() => router.activeTool.get() === "cidr");
  const isJson = computed(() => router.activeTool.get() === "json");

  return html.div(
    { className: "page-shell" },
    html.header(
      { className: "site-header" },
      html.div(
        { className: "site-header-top" },
        html.div(
          { className: "brand-row" },
          html.a(
            {
              href: "/cidr",
              className: "brand-link",
              onclick: (event: Event) => {
                const mouseEvent = event as MouseEvent;
                if (
                  mouseEvent.metaKey ||
                  mouseEvent.ctrlKey ||
                  mouseEvent.shiftKey ||
                  mouseEvent.altKey ||
                  mouseEvent.button !== 0
                ) {
                  return;
                }
                event.preventDefault();
                router.navigate("cidr");
              },
            },
            html.span({ className: "brand-name" }, "outils"),
          ),
          html.span({ className: "brand-badge" }, formatBuildLabel()),
        ),
        html.nav(
          { className: "tool-nav", "aria-label": "Utilities" },
          TOOLS.map((tool) => {
            const isActive = computed(() => router.activeTool.get() === tool.id);
            return html.a(
              {
                href: tool.path,
                className: computed(() =>
                  isActive.get() ? "tool-nav-link is-active" : "tool-nav-link",
                ),
                "aria-current": computed(() => (isActive.get() ? "page" : null)),
                onclick: (event: Event) => {
                  const mouseEvent = event as MouseEvent;
                  if (
                    mouseEvent.metaKey ||
                    mouseEvent.ctrlKey ||
                    mouseEvent.shiftKey ||
                    mouseEvent.altKey ||
                    mouseEvent.button !== 0
                  ) {
                    return;
                  }
                  event.preventDefault();
                  router.navigate(tool.id);
                },
              },
              tool.label,
            );
          }),
        ),
      ),
    ),
    html.main(
      { className: "app-main" },
      When(isCidr, () => CidrCalculator()),
      When(isJson, () => JsonInspector()),
    ),
  );
}
