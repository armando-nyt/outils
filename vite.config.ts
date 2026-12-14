import { defineConfig, loadEnv, type Plugin } from "vite";
import packageJson from "./package.json" with { type: "json" };

function versionMetadataPlugin(metadata: {
  name: string;
  version: string;
  commit: string;
  builtAt: string;
}): Plugin {
  return {
    name: "outils-version-metadata",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "version.json",
        source: `${JSON.stringify(metadata, null, 2)}\n`,
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "");
  const appVersion = env.APP_VERSION?.trim() || packageJson.version;
  const gitSha = env.GIT_SHA?.trim() || "dev";
  const builtAt = env.BUILD_TIME?.trim() || new Date().toISOString();

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __GIT_SHA__: JSON.stringify(gitSha),
    },
    plugins: [
      versionMetadataPlugin({
        name: packageJson.name,
        version: appVersion,
        commit: gitSha,
        builtAt,
      }),
    ],
    build: {
      target: "es2022",
      sourcemap: false,
    },
  };
});
