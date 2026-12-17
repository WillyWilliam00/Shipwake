import { hostname } from "node:os";
import { fileURLToPath } from "node:url";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The dev API (backend `npm run dev`). Never 8790 (an installed Shipwake) or 3773.
const apiPort = process.env.SHIPWAKE_API_PORT ?? "8792";

export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // the integration tests run the backend, whose node:sqlite Vite cannot resolve on Node 22 (see the shim)
      ...(process.env.VITEST
        ? { "node:sqlite": fileURLToPath(new URL("./src/test/integration/node-sqlite.ts", import.meta.url)) }
        : {}),
    },
  },
  build: {
    // the entry holds React DOM, the router, TanStack Query and Zod (route search validation, the API schemas):
    // about 200 kB gzipped, served from the owner's machine; pages, markdown and Shiki languages are split off
    chunkSizeWarningLimit: 700,
  },
  server: {
    host: true,
    port: Number(process.env.SHIPWAKE_WEB_PORT ?? 8793),
    strictPort: true,
    // This machine's name (read at runtime, never committed) and Tailscale MagicDNS names.
    allowedHosts: [hostname(), ".ts.net"],
    proxy: { "/api": `http://127.0.0.1:${apiPort}` },
  },
  test: {
    environment: "happy-dom",
    include: ["src/**/*.test.{ts,tsx}"],
    setupFiles: ["./src/test/setup.ts"],
  },
});
