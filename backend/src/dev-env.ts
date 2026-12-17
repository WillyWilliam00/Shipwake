// Development defaults (`npm run shipwake`, `npm run dev`): config and database in <repo>/.dev unless SHIPWAKE_CONFIG /
// SHIPWAKE_DB say otherwise, so working on Shipwake never touches an installed Shipwake's files.
import { join } from "node:path";
import { ROOT } from "./system/paths.ts";

const DEV_DIR = join(ROOT, ".dev");
process.env.SHIPWAKE_CONFIG ??= join(DEV_DIR, "config.toml");
process.env.SHIPWAKE_DB ??= join(DEV_DIR, "shipwake.db");
