// Agent hook before a shell command: blocks commands that are the human's to run or that can destroy data.
// Rules and their limits: lib/bash-rules.ts. Change a rule there (with its tests); a human who needs to get past it
// once can run the command themselves or override the hook in their own, uncommitted agent settings.
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { checkBash, type BashContext } from "./lib/bash-rules.ts";
import { git, runAgentHook } from "./lib/io.ts";

function scriptsOf(root: string, name: string): string[] {
  const read = (file: string): unknown => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {});
  const rootPkg = read(join(root, "package.json")) as { workspaces?: string[]; scripts?: Record<string, string> };
  const packages = [rootPkg, ...(rootPkg.workspaces ?? []).map((w) => read(join(root, w, "package.json")))];
  return packages.flatMap((pkg) => (pkg as { scripts?: Record<string, string> }).scripts?.[name] ?? []);
}

runAgentHook("guard-bash", ({ command, cwd }) => {
  if (!command) return { kind: "allow" };
  const worktreeRoot = git(["rev-parse", "--show-toplevel"], cwd);
  const tmpDirs = [...new Set([tmpdir(), "/tmp"].flatMap((d) => (existsSync(d) ? [d, realpathSync(d)] : [d])))];
  const ctx: BashContext = {
    cwd,
    home: homedir(),
    tmpDirs,
    worktreeRoot,
    currentBranch: (dir) => git(["symbolic-ref", "--short", "-q", "HEAD"], dir) || undefined,
    npmScripts: (name) => (worktreeRoot === undefined ? [] : scriptsOf(worktreeRoot, name)),
  };
  const reason = checkBash(command, ctx);
  return reason === undefined ? { kind: "allow" } : { kind: "deny", reason };
});
