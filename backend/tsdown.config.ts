// The release bundle's server and CLI: one ESM file, lib/cli.mjs, with every npm dependency inlined so that the
// archive needs no `npm install`. Only Node built-ins stay imports (node:sqlite among them). scripts/bundle.ts runs
// this and adds the assets around it.
import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { cli: "src/cli/main.ts" },
  outDir: process.env.SHIPWAKE_BUNDLE_LIB ?? "dist/lib",
  format: "esm",
  platform: "node",
  target: "node22.16",
  fixedExtension: true,
  dts: false,
  sourcemap: false,
  clean: true,
  // inline every dependency (workspace packages included); the output may import Node built-ins only
  deps: { alwaysBundle: [/./], onlyBundle: false, onlyImport: [] },
});
