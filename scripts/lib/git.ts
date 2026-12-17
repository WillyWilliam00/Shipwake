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
