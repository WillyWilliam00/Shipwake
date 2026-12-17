// Where the developer's customer denylist lives and what to say when it is missing. The file sits in the clone's
// common git folder, so every worktree of the clone shares one list and git never commits it. Each developer writes
// their own (format: examples/denylist.example.txt); agents never create, read or fill it: they do not know the clients.
import { join, resolve } from "node:path";
import { gitOutput } from "./git.ts";

const DENYLIST_FILE = "shipwake-denylist.txt";

/** The clone's common git folder (shared by all its worktrees), or undefined outside a git repository. */
export function gitCommonDir(cwd = process.cwd()): string | undefined {
  try {
    return resolve(cwd, gitOutput(["rev-parse", "--git-common-dir"], cwd).trim());
  } catch {
    return undefined;
  }
}

export function denylistPath(commonDir: string): string {
  return join(commonDir, DENYLIST_FILE);
}

export function missingDenylistNotice(path: string): string {
  return `no customer denylist at ${path}, so the leak scan checks only secrets. Copy examples/denylist.example.txt to ${path} and add your clients (CONTRIBUTING.md, "Leak scan").`;
}
