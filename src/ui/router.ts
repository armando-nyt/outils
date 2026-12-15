import type { Readable } from "chico";
import { signal } from "chico";

export type ToolId = "cidr" | "json";

export type ToolDefinition = {
  id: ToolId;
  path: string;
  label: string;
  title: string;
};

export const CIDR_TOOL: ToolDefinition = {
  id: "cidr",
  path: "/cidr",
  label: "IPv4 CIDR",
  title: "outils — IPv4 CIDR Calculator",
};

export const JSON_TOOL: ToolDefinition = {
  id: "json",
  path: "/json",
  label: "JSON Inspector",
  title: "outils — JSON Inspector",
};

export const TOOLS: readonly ToolDefinition[] = [CIDR_TOOL, JSON_TOOL];

export function resolveToolFromPath(pathname: string): ToolId {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === "/json") return "json";
  return "cidr";
}

export function getToolDefinition(id: ToolId): ToolDefinition {
  return id === "json" ? JSON_TOOL : CIDR_TOOL;
}

export type AppRouter = {
  activeTool: Readable<ToolId>;
  navigate(toolId: ToolId): void;
  destroy(): void;
};

export function createRouter(): AppRouter {
  const initialTool = resolveToolFromPath(window.location.pathname);
  const activeTool = signal<ToolId>(initialTool);
  document.title = getToolDefinition(initialTool).title;

  const handlePopState = () => {
    const nextTool = resolveToolFromPath(window.location.pathname);
    activeTool.set(nextTool);
    document.title = getToolDefinition(nextTool).title;
  };

  window.addEventListener("popstate", handlePopState);

  function navigate(toolId: ToolId): void {
    const def = getToolDefinition(toolId);
    if (window.location.pathname !== def.path) {
      window.history.pushState(null, "", def.path);
    }
    activeTool.set(toolId);
    document.title = def.title;
  }

  function destroy(): void {
    window.removeEventListener("popstate", handlePopState);
  }

  return {
    activeTool,
    navigate,
    destroy,
  };
}
