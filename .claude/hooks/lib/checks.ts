// What fmt-lint-on-edit (PostToolUse) and stop-check (Stop) run for a set of files, as pure functions.

export interface EditPlan {
  prettier: boolean;
  eslint: boolean;
  /** shared/src/entry.ts changed: schema/entry.schema.json must still match the generated schema. */
  entrySchema: boolean;
  /** backend/src/db/schema.ts changed: a migration must be generated. */
  migrationReminder: boolean;
}

const PRETTIER_FILES = /\.(js|mjs|cjs|jsx|ts|mts|cts|tsx|json|jsonc|css|md|yml|yaml|html)$/;
const SCRIPT_FILES = /\.(js|mjs|cjs|ts|mts|cts|tsx)$/;
/** ESLint covers the new workspaces and the tooling; the old src/, web/ and tests/ are not linted. */
const LINTED = /^(frontend|backend|shared|scripts|\.claude\/hooks)\/|^[^/]+$/;

/** `rel` is the edited file relative to the repository root, with `/` separators. */
export function planEdit(rel: string): EditPlan {
  return {
    prettier: PRETTIER_FILES.test(rel),
    eslint: SCRIPT_FILES.test(rel) && LINTED.test(rel),
    entrySchema: rel === "shared/src/entry.ts",
    migrationReminder: rel === "backend/src/db/schema.ts",
  };
}

export const MIGRATION_REMINDER =
  "backend/src/db/schema.ts changed: generate the migration with `npm run db:generate -w @devlog/backend` (FTS5 tables and triggers go in a custom migration: `npx drizzle-kit generate --custom --name <name>` in backend/), and never use drizzle-kit push.";

export const ENTRY_SCHEMA_COMMAND = "npm run devlog -- schema > schema/entry.schema.json";

export interface StopPlan {
  /** Arguments for `npm`, one typecheck per entry. */
  typecheck: string[][];
  /** Vitest projects (directories relative to the root) and the changed files to run `vitest related` on. */
  vitest: { dir: string; files: string[] }[];
}

const TS_FILES = /\.(ts|mts|cts|tsx)$/;

/** The checks to run before the agent stops, for the files changed since the branch left main; undefined: none. */
export function planStop(changed: string[]): StopPlan | undefined {
  const ts = changed.filter((f) => TS_FILES.test(f) && !/^(src|web|tests)\//.test(f));
  if (ts.length === 0) return undefined;
  const touches = (area: string) => ts.some((f) => f.startsWith(`${area}/`));
  const shared = touches("shared");
  const backend = shared || touches("backend");
  // The frontend imports @devlog/shared and the backend's AppType.
  const frontend = backend || touches("frontend");
  const tooling = ts.some((f) => /^(scripts|\.claude\/hooks)\//.test(f) || !f.includes("/"));

  const typecheck: string[][] = [];
  if (tooling) typecheck.push(["run", "typecheck:legacy"]);
  if (shared) typecheck.push(["run", "typecheck", "-w", "@devlog/shared"]);
  if (backend) typecheck.push(["run", "typecheck", "-w", "@devlog/backend"]);
  if (frontend) typecheck.push(["run", "typecheck", "-w", "@devlog/frontend"]);

  const vitest: StopPlan["vitest"] = [];
  if (tooling) vitest.push({ dir: ".", files: ts });
  if (shared || touches("backend")) vitest.push({ dir: "backend", files: ts });
  if (shared || touches("frontend")) vitest.push({ dir: "frontend", files: ts });
  return { typecheck, vitest };
}
