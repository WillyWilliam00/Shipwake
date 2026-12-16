// Development defaults (`npm run devlog`, `npm run dev`): config and database in <repo>/.dev unless DEVLOG_CONFIG /
// DEVLOG_DB say otherwise, so working on devlog never touches an installed devlog's files.
import { join } from "node:path";
import { ROOT } from "./system/paths.ts";

const DEV_DIR = join(ROOT, ".dev");
process.env.DEVLOG_CONFIG ??= join(DEV_DIR, "config.toml");
process.env.DEVLOG_DB ??= join(DEV_DIR, "devlog.db");
