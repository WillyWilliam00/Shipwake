// Agent hook after a file edit: formats and lints the edited files only, and returns what the agent must fix now
// (ESLint errors, a stale schema/entry.schema.json). Fast on purpose: no typecheck here, that runs in stop-check
// before the agent finishes.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { ENTRY_SCHEMA_COMMAND, MIGRATION_REMINDER, planEdit } from "./lib/checks.ts";
import { repoRoot, runAgentHook } from "./lib/io.ts";
import { isStrictlyInside } from "./lib/paths.ts";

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

runAgentHook("fmt-lint-on-edit", async ({ files, cwd }) => {
  const root = repoRoot(cwd);
  const problems: string[] = [];
  let reminder = false;
  for (const file of files) {
    if (!existsSync(file) || !isStrictlyInside(file, root)) continue;
    const plan = planEdit(relative(root, file).split(sep).join("/"));
    if (plan.prettier) {
      const result = bin(root, "prettier", ["--write", "--ignore-unknown", "--log-level", "warn", file]);
      if (result && result.status !== 0) problems.push(`prettier could not format ${file}:\n${result.stderr}`);
    }
    if (plan.eslint) {
      const result = bin(root, "eslint", ["--fix", "--no-warn-ignored", file]);
      if (result?.status === 1) problems.push(`ESLint errors remain; fix them now:\n${result.stdout.trim()}`);
      else if (result && result.status !== 0)
        process.stderr.write(`fmt-lint-on-edit: ESLint failed to run:\n${result.stderr}`);
    }
    if (plan.entrySchema && !(await entrySchemaIsCurrent(root))) {
      problems.push(
        `schema/entry.schema.json no longer matches shared/src/entry.ts: regenerate it with \`${ENTRY_SCHEMA_COMMAND}\`.`,
      );
    }
    reminder ||= plan.migrationReminder;
  }
  if (problems.length > 0) {
    return { kind: "feedback", message: [...problems, ...(reminder ? [MIGRATION_REMINDER] : [])].join("\n\n") };
  }
  return reminder ? { kind: "context", text: MIGRATION_REMINDER } : { kind: "allow" };
});
