declare const __APP_VERSION__: string | undefined;
declare const __GIT_SHA__: string | undefined;

export const APP_VERSION = typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.1.0";
export const GIT_SHA = typeof __GIT_SHA__ === "string" ? __GIT_SHA__ : "dev";

export function formatBuildLabel(version = APP_VERSION, gitSha = GIT_SHA): string {
  const normalizedSha = gitSha.trim();
  if (normalizedSha.length === 0 || normalizedSha === "dev" || normalizedSha === "unknown") {
    return `v${version}`;
  }
  return `v${version} (${normalizedSha.slice(0, 7)})`;
}
