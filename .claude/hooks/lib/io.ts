// Reading a Claude Code hook's input and answering it. Exit code 2 blocks the tool call (PreToolUse), returns the
// message to the agent (PostToolUse) or keeps the agent working (Stop); stderr is what the agent reads.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

export interface HookInput {
  cwd?: string;
  hook_event_name?: string;
  tool_name?: string;
  tool_input?: { command?: string; file_path?: string; notebook_path?: string };
  stop_hook_active?: boolean;
}

export function readHookInput(): HookInput {
  const text = readFileSync(0, "utf8");
  return text.trim() === "" ? {} : (JSON.parse(text) as HookInput);
}

/** Ends the hook with exit code 2 and `message` for the agent. */
export function feedBack(hook: string, message: string): never {
  process.stderr.write(`${hook}: ${message}\n`);
  process.exit(2);
}

/** The project directory: Claude Code's CLAUDE_PROJECT_DIR, else the session's working directory. */
export function projectDir(input: HookInput): string {
  return process.env.CLAUDE_PROJECT_DIR ?? input.cwd ?? process.cwd();
}

/** Runs git and returns its trimmed output, or undefined when it fails. */
export function git(args: string[], cwd: string): string | undefined {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return undefined;
  }
}

/**
 * Runs a hook's main function. An unexpected error does not block the agent (exit 1 shows it to the human): a broken
 * guard must not stop all work, and the tests keep the guards working.
 */
export function runHook(hook: string, main: () => void): void {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${hook}: internal error, the hook did not run: ${String(error)}\n`);
    process.exit(1);
  }
}
