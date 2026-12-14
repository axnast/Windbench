import { defineConfig } from "vite";

/**
 * GitHub Pages serves project sites from /<repo>/. Override with VITE_BASE
 * in CI; local development and the preview server use "/".
 */
const base = process.env.VITE_BASE ?? "/";

export default defineConfig({
  base,
  build: {
    target: "es2022",
    outDir: "dist",
    rollupOptions: {
      input: {
        main: "index.html",
        ops: "ops.html",
        // Directory entry so /ops/ (and extensionless /ops) resolve on
        // GitHub Pages, not only /ops.html.
        opsDir: "ops/index.html",
      },
    },
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
  },
});
