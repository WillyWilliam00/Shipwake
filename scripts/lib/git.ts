// git helpers for the development scripts and hooks.
import { execFileSync } from "node:child_process";

/** Runs git and returns its output; throws when git fails. */
export function gitOutput(args: string[], cwd = process.cwd()): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/** The commit where the current branch left main (origin/main when there is no local main), or undefined. */
export function mergeBaseWithMain(cwd = process.cwd()): string | undefined {
  for (const ref of ["origin/main", "main"]) {
    try {
      return gitOutput(["merge-base", "HEAD", ref], cwd).trim();
    } catch {
      // try the next ref
    }
  }
  return undefined;
}
