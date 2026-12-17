import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { crx } from "@crxjs/vite-plugin";
import { resolve } from "path";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import chromeManifest from "./manifest.json";
import firefoxManifest from "./manifest.firefox.json";
import pkg from "./package.json";

const appVersion = process.env.RESENSA_VERSION?.trim() || pkg.version;

// Vite's dynamic-import helper preloads CSS deps with an absolute "/assets/..."
// URL. Content scripts run on youtube.com, so those requests hit the page origin
// and fail (mermaid renders through dynamic imports). CRX injects the content
// stylesheet via the manifest already, so strip the generated preload dep lists
// from the emitted chunks once Vite has finished writing them.
function dropCssPreloadDeps(): Plugin {
  let outDir = "";
  return {
    name: "resensa-drop-css-preload-deps",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const assetsDir = resolve(outDir, "assets");
      let names: string[];
      try {
        names = readdirSync(assetsDir);
      } catch {
        return;
      }
      for (const name of names) {
        if (!name.endsWith(".js")) continue;
        const file = resolve(assetsDir, name);
        const src = readFileSync(file, "utf8");
        if (!src.includes("__vite__mapDeps(")) continue;
        const next = src.replace(/__vite__mapDeps\(\[[^\]]*\]\)/g, "[]");
        if (next !== src) writeFileSync(file, next);
      }
    },
  };
}

type Target = "chrome" | "firefox";
const target = (process.env.BROWSER_TARGET ?? "chrome") as Target;
const baseManifest = target === "firefox" ? firefoxManifest : chromeManifest;
const manifest: Record<string, unknown> = {
  ...baseManifest,
  version: appVersion,
};

export default defineConfig({
  plugins: [
    react(),
    dropCssPreloadDeps(),
    crx({
      manifest: manifest as unknown as Parameters<typeof crx>[0]["manifest"],
      browser: target === "firefox" ? "firefox" : "chrome",
    }),
  ],
  resolve: {
    alias: {
      "@shared": resolve(__dirname, "src/shared"),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    hmr: { port: 5173 },
    cors: true,
  },
  build: {
    outDir: target === "firefox" ? "dist-firefox" : "dist",
    // CRX injects the content stylesheet itself. Vite's module preload helper
    // resolves CSS deps against the host page origin (youtube.com), which breaks
    // dynamic imports such as mermaid, so dynamic chunks are imported directly.
    modulePreload: false,
    rollupOptions: {
      input: {
        popup: resolve(__dirname, "src/popup/index.html"),
      },
    },
  },
});
