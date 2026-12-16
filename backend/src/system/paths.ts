// Locations inside the clone devlog runs from, and its version.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The repository root (devlog runs from its git clone until phase 3 ships a bundle). */
export const ROOT = join(import.meta.dirname, "..", "..", "..");
/** Product skills, installed into users' homes by `devlog skills install`. */
export const SKILLS_DIR = join(ROOT, "skills");
/** Generic technology aliases. */
export const SEED_ALIASES = join(ROOT, "seed", "aliases.toml");
/** The JSON Schema of an entry, for agents (generated from @devlog/shared's entrySchema). */
export const ENTRY_SCHEMA = join(ROOT, "schema", "entry.schema.json");
/** The built web UI, served with an SPA fallback when it exists (phase 2). */
export const WEB_DIST = join(ROOT, "frontend", "dist");
/** The `./devlog` launcher. */
export const LAUNCHER = join(ROOT, "devlog");

/** Version from the root package.json, the single source of truth (bumped by release-please). */
export const VERSION: string = (JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string })
  .version;
