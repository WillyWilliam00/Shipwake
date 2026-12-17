// Claude Code PreToolUse hook on Edit, Write, MultiEdit and NotebookEdit: blocks writes to the old code, generated
// files, secrets, databases and the user's devlog data. Rules and their limits: .claude/hooks/lib/path-rules.ts.
// The rule for src/, web/ and tests/ goes away in phase 4 of the rewrite, with the old code.
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { checkPath, type PathContext } from "./lib/path-rules.ts";
import { feedBack, git, projectDir, readHookInput, runHook } from "./lib/io.ts";

/** The real path of `file`, resolving symlinks in the part of it that exists. */
function realPath(file: string): string {
  if (existsSync(file)) return realpathSync(file);
  const parent = dirname(file);
  return parent === file ? file : join(realPath(parent), basename(file));
}

runHook("guard-paths", () => {
  const input = readHookInput();
  const target = input.tool_input?.file_path ?? input.tool_input?.notebook_path;
  if (!target) return;
  const cwd = input.cwd ?? projectDir(input);
  const file = resolve(cwd, target);
  const home = homedir();
  const ctx: PathContext = {
    projectRoot: git(["rev-parse", "--show-toplevel"], projectDir(input)) ?? projectDir(input),
    home,
    configHome: process.env.XDG_CONFIG_HOME || join(home, ".config"),
    dataHome: process.env.XDG_DATA_HOME || join(home, ".local", "share"),
  };
  const reason = checkPath(file, ctx) ?? checkPath(realPath(file), ctx);
  if (reason !== undefined) feedBack("guard-paths", reason);
});
