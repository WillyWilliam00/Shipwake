// Claude Code PostToolUse hook on Edit, Write and MultiEdit: formats and lints the edited file only, and returns what
// the agent must fix now (ESLint errors, a stale schema/entry.schema.json). Fast on purpose: no typecheck here, that
// runs in stop-check before the agent finishes.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { ENTRY_SCHEMA_COMMAND, MIGRATION_REMINDER, planEdit } from "./lib/checks.ts";
import { feedBack, git, projectDir, readHookInput, runHook } from "./lib/io.ts";
import { isStrictlyInside } from "./lib/paths.ts";

const HOOK = "fmt-lint-on-edit";

function bin(root: string, name: string, args: string[]) {
  const path = join(root, "node_modules", ".bin", name);
  if (!existsSync(path)) return undefined;
  return spawnSync(path, args, { cwd: root, encoding: "utf8" });
}

async function entrySchemaIsCurrent(root: string): Promise<boolean> {
  const shared = (await import(pathToFileURL(join(root, "shared", "src", "index.ts")).href)) as {
    entryJsonSchema?: () => unknown;
  };
  if (typeof shared.entryJsonSchema !== "function") return true;
  const committed: unknown = JSON.parse(readFileSync(join(root, "schema", "entry.schema.json"), "utf8"));
  return isDeepStrictEqual(committed, JSON.parse(JSON.stringify(shared.entryJsonSchema())));
}

async function main() {
  const input = readHookInput();
  const target = input.tool_input?.file_path;
  if (!target) return;
  const root = git(["rev-parse", "--show-toplevel"], projectDir(input)) ?? projectDir(input);
  const file = resolve(input.cwd ?? root, target);
  if (!existsSync(file) || !isStrictlyInside(file, root)) return;
  const plan = planEdit(relative(root, file).split(sep).join("/"));

  if (plan.prettier) {
    const result = bin(root, "prettier", ["--write", "--ignore-unknown", "--log-level", "warn", file]);
    if (result && result.status !== 0) feedBack(HOOK, `prettier could not format the file:\n${result.stderr}`);
  }
  if (plan.eslint) {
    const result = bin(root, "eslint", ["--fix", "--no-warn-ignored", file]);
    if (result?.status === 1) feedBack(HOOK, `ESLint errors remain; fix them now:\n${result.stdout.trim()}`);
    if (result && result.status !== 0) process.stderr.write(`${HOOK}: ESLint failed to run:\n${result.stderr}`);
  }
  if (plan.entrySchema && !(await entrySchemaIsCurrent(root))) {
    feedBack(
      HOOK,
      `schema/entry.schema.json no longer matches shared/src/entry.ts: regenerate it with \`${ENTRY_SCHEMA_COMMAND}\`.`,
    );
  }
  if (plan.migrationReminder) {
    process.stdout.write(
      JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: MIGRATION_REMINDER } }),
    );
  }
}

runHook(HOOK, () => {
  main().catch((error: unknown) => {
    process.stderr.write(`${HOOK}: internal error, the hook did not run: ${String(error)}\n`);
    process.exit(1);
  });
});
