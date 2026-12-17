// node:sqlite for the integration tests on Node 22: Node 22 leaves it out of `builtinModules`, so Vite would try to
// bundle the backend's `import { DatabaseSync } from "node:sqlite"` into the happy-dom environment and fail.
// vite.config.ts points node:sqlite here in tests; createRequire loads the real module.
import { createRequire } from "node:module";
import type * as Sqlite from "node:sqlite";

const sqlite = createRequire(import.meta.url)("node:sqlite") as typeof Sqlite;

export const { DatabaseSync } = sqlite;
