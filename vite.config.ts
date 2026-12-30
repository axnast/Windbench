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
    // Three.js is a single 580 kB vendor chunk; warn above it, not at the
    // default 500 kB. The app chunks themselves stay well under 100 kB.
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      input: {
        main: "index.html",
        ops: "ops.html",
        // Directory entry so /ops/ (and extensionless /ops) resolve on
        // GitHub Pages, not only /ops.html.
        opsDir: "ops/index.html",
        // GitHub Pages serves this for unknown paths.
        notFound: "404.html",
      },
      output: {
        // Three.js is the only large dependency; split it out so the viewer
        // shell (and the Ops page) stay small and cacheable across deploys.
        codeSplitting: {
          groups: [{ name: "three", test: /[\\/]node_modules[\\/]three[\\/]/ }],
        },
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
