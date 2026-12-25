import { defineConfig } from "vite";
import { localOverlay } from "./tools/site/local-overlay.ts";
import { publicPages } from "./tools/site/public-pages.ts";

export default defineConfig(({ mode }) => ({
  base: "./",
  build: { target: "es2022", chunkSizeWarningLimit: 1200 },
  plugins: [localOverlay(), publicPages({ site: process.env.SITE_URL, repo: process.env.REPO_URL, artifact: mode === "artifact" })],
}));
