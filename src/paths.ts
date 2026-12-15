// Locations inside the clone. devlog always runs from its git clone (see ./devlog).
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const ROOT = join(import.meta.dirname, "..");
export const LAUNCHER = join(ROOT, "devlog");
export const WEB_DIR = join(ROOT, "web");
export const SKILLS_DIR = join(ROOT, "skills");

/** Version from package.json, the single source of truth (bumped by release-please). */
export const VERSION: string = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
