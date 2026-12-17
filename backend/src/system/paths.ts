// Where devlog's own files are, and its version. devlog runs either from the sources (a git clone: `npm run devlog`,
// `npm run dev`) or from a release bundle (scripts/bundle.ts), which keeps the same asset folders at its top:
//
//   devlog-<version>/  bin/devlog  lib/cli.mjs  frontend/dist/  migrations/  seed/  schema/  skills/  VERSION
//
// In the bundle every module is inlined into lib/, so `import.meta.dirname` is <bundle>/lib; in the sources it is
// backend/src/system. Nothing here assumes a git checkout.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const bundleRoot = join(import.meta.dirname, "..");

/** True when devlog runs from a release bundle, false for a development build (the sources). */
export const BUNDLED = existsSync(join(bundleRoot, "VERSION")) && existsSync(join(bundleRoot, "bin", "devlog"));

/** The bundle's top folder, or the repository root for a development build. */
export const ROOT = BUNDLED ? bundleRoot : join(import.meta.dirname, "..", "..", "..");
/** Product skills, installed into users' homes by `devlog skills install`. */
export const SKILLS_DIR = join(ROOT, "skills");
/** Generic technology aliases. */
export const SEED_ALIASES = join(ROOT, "seed", "aliases.toml");
/** The JSON Schema of an entry, for agents (generated from @devlog/shared's entrySchema). */
export const ENTRY_SCHEMA = join(ROOT, "schema", "entry.schema.json");
/** The built web UI, served with an SPA fallback when it exists. */
export const WEB_DIST = join(ROOT, "frontend", "dist");
/** The Drizzle migrations (one folder with a migration.sql each). */
export const MIGRATIONS_DIR = BUNDLED ? join(ROOT, "migrations") : join(ROOT, "backend", "src", "db", "migrations");
/** Invented tasks for `devlog demo`. */
export const DEMO_DATA = BUNDLED
  ? join(ROOT, "lib", "demo-data.json")
  : join(ROOT, "backend", "src", "services", "demo-data.json");
/** The script that runs the CLI, for the server's child processes (run with the same Node flags). */
export const CLI_ENTRY = BUNDLED ? join(ROOT, "lib", "cli.mjs") : join(ROOT, "backend", "src", "cli", "main.ts");
/** The launcher the `devlog` command on PATH points at (bundle only). */
export const LAUNCHER = join(ROOT, "bin", "devlog");

/** The bundle's VERSION file, or the root package.json for a development build (bumped by release-please). */
export const VERSION: string = BUNDLED
  ? readFileSync(join(ROOT, "VERSION"), "utf8").trim()
  : (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string }).version;
