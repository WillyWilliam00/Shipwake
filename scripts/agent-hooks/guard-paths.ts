// Agent hook before a file edit: blocks writes to the old code, generated files, secrets, databases and the user's
// devlog data. Rules and their limits: lib/path-rules.ts. The rule for src/, web/ and tests/ goes away in phase 4 of
// the rewrite, with the old code.
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { checkPath, type PathContext } from "./lib/path-rules.ts";
import { repoRoot, runAgentHook } from "./lib/io.ts";

/** The real path of `file`, resolving symlinks in the part of it that exists. */
function realPath(file: string): string {
  if (existsSync(file)) return realpathSync(file);
  const parent = dirname(file);
  return parent === file ? file : join(realPath(parent), basename(file));
}

runAgentHook("guard-paths", ({ files, cwd }) => {
  const home = homedir();
  const ctx: PathContext = {
    projectRoot: repoRoot(cwd),
    home,
    configHome: process.env.XDG_CONFIG_HOME || join(home, ".config"),
    dataHome: process.env.XDG_DATA_HOME || join(home, ".local", "share"),
  };
  for (const file of files) {
    const reason = checkPath(file, ctx) ?? checkPath(realPath(file), ctx);
    if (reason !== undefined) return { kind: "deny", reason: files.length > 1 ? `${file}: ${reason}` : reason };
  }
  return { kind: "allow" };
});
