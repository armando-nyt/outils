export type ToolId = "cidr" | "json" | "cron" | "jwt" | "diff" | "encode" | "yaml";

/** What the app is showing: a tool, or the home page that lists them. */
export type Page = "home" | ToolId;

export type ToolDefinition = {
  id: ToolId;
  path: string;
  label: string;
  summary: string;
  title: string;
};

export const TOOLS: readonly ToolDefinition[] = [
  {
    id: "jwt",
    path: "/jwt",
    label: "JWT",
    summary: "Decode a token, check its expiry",
    title: "outils — JWT Inspector",
  },
  {
    id: "cron",
    path: "/cron",
    label: "Cron",
    summary: "Read or write a schedule",
    title: "outils — Cron Interpreter",
  },
  {
    id: "json",
    path: "/json",
    label: "JSON",
    summary: "Format, fold and mask values",
    title: "outils — JSON Inspector",
  },
  {
    id: "yaml",
    path: "/yaml",
    label: "YAML",
    summary: "Convert to JSON and back",
    title: "outils — YAML and JSON Converter",
  },
  {
    id: "diff",
    path: "/diff",
    label: "Diff",
    summary: "Compare two texts",
    title: "outils — Text Diff",
  },
  {
    id: "encode",
    path: "/encode",
    label: "Encode",
    summary: "Convert Base64, URL and hex",
    title: "outils — Encode and Decode",
  },
  {
    id: "cidr",
    path: "/cidr",
    label: "CIDR",
    summary: "Size an IPv4 subnet",
    title: "outils — IPv4 CIDR Calculator",
  },
];

const HOME = { path: "/", title: "outils" };

export function resolvePageFromPath(pathname: string): Page {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  return TOOLS.find((tool) => tool.path === normalized)?.id ?? "home";
}

function getLocation(page: Page): { path: string; title: string } {
  return TOOLS.find((tool) => tool.id === page) ?? HOME;
}

export type AppRouter = {
  readonly page: Page;
  navigate(page: Page): void;
  /** Calls `listener` after each navigation, even to the page already showing. Returns a function that stops it. */
  onChange(listener: () => void): () => void;
  destroy(): void;
};

export function createRouter(): AppRouter {
  let page = resolvePageFromPath(window.location.pathname);
  const listeners = new Set<() => void>();
  document.title = getLocation(page).title;

  function setPage(next: Page): void {
    page = next;
    document.title = getLocation(page).title;
    for (const listener of listeners) listener();
  }

  const handlePopState = () => setPage(resolvePageFromPath(window.location.pathname));
  window.addEventListener("popstate", handlePopState);

  return {
    get page() {
      return page;
    },
    navigate(next) {
      const { path } = getLocation(next);
      if (window.location.pathname !== path) window.history.pushState(null, "", path);
      setPage(next);
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    destroy() {
      window.removeEventListener("popstate", handlePopState);
    },
  };
}
