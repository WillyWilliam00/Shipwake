// Running an agent hook: `node scripts/agent-hooks/<hook>.ts <claude|codex|cursor>` reads the harness's JSON on
// stdin, hands the hook a HookInput and writes the harness's answer (lib/harness.ts).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseHarness, parseInput, render, type HookInput, type HookName, type Outcome } from "./harness.ts";

/** Runs git and returns its trimmed output, or undefined when it fails. */
export function git(args: string[], cwd: string): string | undefined {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return undefined;
  }
}

/** The root of the git worktree that contains `cwd`, or `cwd` itself outside git. */
export function repoRoot(cwd: string): string {
  return git(["rev-parse", "--show-toplevel"], cwd) ?? cwd;
}

/**
 * Runs a hook. When the hook itself fails, it exits 1 with the error: Claude Code and Codex then let the action
 * through and show the error to the human (a broken guard must not stop all work; the tests keep the guards
 * working), while Cursor blocks it for the guards, which set failClosed.
 */
export function runAgentHook(hook: HookName, main: (input: HookInput) => Outcome | Promise<Outcome>): void {
  const fail = (error: unknown) => {
    process.stderr.write(`${hook}: internal error, the hook did not run: ${String(error)}\n`);
    process.exit(1);
  };
  try {
    const harness = parseHarness(process.argv[2]);
    const text = readFileSync(0, "utf8");
    const raw = (text.trim() === "" ? {} : JSON.parse(text)) as Record<string, unknown>;
    const input = parseInput(harness, hook, raw, process.env);
    Promise.resolve(main(input))
      .then((outcome) => {
        const event = typeof raw.hook_event_name === "string" ? raw.hook_event_name : undefined;
        const { stdout, stderr, exitCode } = render(harness, hook, outcome, event);
        if (stdout) process.stdout.write(stdout);
        if (stderr) process.stderr.write(stderr);
        process.exitCode = exitCode;
      })
      .catch(fail);
  } catch (error) {
    fail(error);
  }
}
