export type ToolId = "cidr" | "json" | "cron" | "jwt";

export type ToolDefinition = {
  id: ToolId;
  path: string;
  label: string;
  title: string;
};

const DEFAULT_TOOL: ToolDefinition = {
  id: "cidr",
  path: "/cidr",
  label: "IPv4 CIDR",
  title: "outils — IPv4 CIDR Calculator",
};

export const TOOLS: readonly ToolDefinition[] = [
  DEFAULT_TOOL,
  {
    id: "json",
    path: "/json",
    label: "JSON Inspector",
    title: "outils — JSON Inspector",
  },
  {
    id: "cron",
    path: "/cron",
    label: "Cron Interpreter",
    title: "outils — Cron Interpreter",
  },
  {
    id: "jwt",
    path: "/jwt",
    label: "JWT Inspector",
    title: "outils — JWT Inspector",
  },
];

export function resolveToolFromPath(pathname: string): ToolId {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  const match = TOOLS.find((tool) => tool.path === normalized);
  return match ? match.id : DEFAULT_TOOL.id;
}

function getToolDefinition(id: ToolId): ToolDefinition {
  return TOOLS.find((tool) => tool.id === id) ?? DEFAULT_TOOL;
}

export type AppRouter = {
  readonly activeTool: ToolId;
  navigate(toolId: ToolId): void;
  /** Calls `listener` after the active tool changes. Returns a function that stops it. */
  onChange(listener: () => void): () => void;
  destroy(): void;
};

export function createRouter(): AppRouter {
  let activeTool = resolveToolFromPath(window.location.pathname);
  const listeners = new Set<() => void>();
  document.title = getToolDefinition(activeTool).title;

  function setActiveTool(toolId: ToolId): void {
    activeTool = toolId;
    document.title = getToolDefinition(toolId).title;
    for (const listener of listeners) listener();
  }

  const handlePopState = () => setActiveTool(resolveToolFromPath(window.location.pathname));
  window.addEventListener("popstate", handlePopState);

  return {
    get activeTool() {
      return activeTool;
    },
    navigate(toolId) {
      const { path } = getToolDefinition(toolId);
      if (window.location.pathname !== path) window.history.pushState(null, "", path);
      setActiveTool(toolId);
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
