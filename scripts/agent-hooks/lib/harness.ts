// One implementation of the agent hooks, several harnesses. Each harness (Claude Code, Codex) sends its own
// JSON on stdin and expects its own answer; this file turns its input into a HookInput and an Outcome into its
// answer, as pure functions. The hooks themselves (../*.ts) only see HookInput and return an Outcome.
import { isAbsolute, resolve } from "node:path";

export type Harness = "claude" | "codex";
export type HookName = "guard-bash" | "guard-paths" | "fmt-lint-on-edit" | "stop-check" | "denylist-notice";

export interface HookInput {
  /** The session's working directory. */
  cwd: string;
  /** The shell command (guard-bash). */
  command?: string;
  /** Absolute paths of the files an edit touches (guard-paths, fmt-lint-on-edit). */
  files: string[];
  /** The stop hook already continued the agent once: let it stop now. */
  stopActive: boolean;
}

export type Outcome =
  | { kind: "allow" }
  /** Refuse the action (before it runs). */
  | { kind: "deny"; reason: string }
  /** Tell the agent what to fix now (after an edit) or keep it working (stop). */
  | { kind: "feedback"; message: string }
  /** Add context for the agent without blocking anything. */
  | { kind: "context"; text: string };

export interface Answer {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export function parseHarness(value: string | undefined): Harness {
  if (value === undefined || value === "claude" || value === "codex") return value ?? "claude";
  throw new Error(`unknown harness "${value}" (claude or codex)`);
}

type Raw = Record<string, unknown>;
const str = (value: unknown): string | undefined => (typeof value === "string" && value !== "" ? value : undefined);
const obj = (value: unknown): Raw => (typeof value === "object" && value !== null ? (value as Raw) : {});

/** The files an `apply_patch` envelope (Codex) adds, updates, deletes or moves to, as written in the patch. */
export function patchFiles(patch: string): string[] {
  const files: string[] = [];
  for (const line of patch.split("\n")) {
    const match = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/.exec(line.trimEnd());
    if (match) files.push(match[1].trim());
  }
  return [...new Set(files)];
}

/** The files a patch leaves on disk (not deleted), for formatting after the edit. */
function patchFilesKept(patch: string): string[] {
  const deleted = new Set(
    patch
      .split("\n")
      .map((line) => /^\*\*\* Delete File: (.+)$/.exec(line.trimEnd())?.[1].trim())
      .filter((f): f is string => f !== undefined),
  );
  return patchFiles(patch).filter((f) => !deleted.has(f));
}

/** A file path from a tool input, under the names the harnesses use. */
function toolFile(input: Raw): string | undefined {
  return str(input.file_path) ?? str(input.notebook_path) ?? str(input.path) ?? str(input.target_file);
}

export function parseInput(
  harness: Harness,
  hook: HookName,
  raw: Raw,
  env: Record<string, string | undefined>,
): HookInput {
  const toolInput = obj(raw.tool_input);
  const cwd =
    str(raw.cwd) ??
    str(toolInput.working_directory) ??
    (harness === "claude" ? env.CLAUDE_PROJECT_DIR : undefined) ??
    env.PWD ??
    ".";
  const absolute = (files: (string | undefined)[]) =>
    files.filter((f): f is string => f !== undefined).map((f) => (isAbsolute(f) ? f : resolve(cwd, f)));

  let command: string | undefined;
  let files: string[];
  const stopActive = raw.stop_hook_active === true;
  if (harness === "codex" && raw.tool_name === "apply_patch") {
    const patch = str(toolInput.command) ?? "";
    files = absolute(hook === "fmt-lint-on-edit" ? patchFilesKept(patch) : patchFiles(patch));
  } else {
    command = str(toolInput.command);
    files = absolute([toolFile(toolInput)]);
  }
  return { cwd, command: hook === "guard-bash" ? command : undefined, files, stopActive };
}

const EVENTS: Record<HookName, string> = {
  "guard-bash": "PreToolUse",
  "guard-paths": "PreToolUse",
  "fmt-lint-on-edit": "PostToolUse",
  "stop-check": "Stop",
  "denylist-notice": "SessionStart",
};

const answer = (stdout: unknown, exitCode = 0, stderr = ""): Answer => ({
  stdout: stdout === undefined ? "" : JSON.stringify(stdout),
  stderr,
  exitCode,
});

/**
 * The answer for `outcome`. Claude Code and Codex share a protocol: exit code 2 with the reason on stderr blocks a
 * tool call, returns feedback after one, or keeps the agent working at stop; context goes in hookSpecificOutput.
 */
export function render(_harness: Harness, hook: HookName, outcome: Outcome): Answer {
  if (outcome.kind === "deny") return answer(undefined, 2, `${hook}: ${outcome.reason}\n`);
  if (outcome.kind === "feedback") return answer(undefined, 2, `${hook}: ${outcome.message}\n`);
  if (outcome.kind === "context") {
    return answer({ hookSpecificOutput: { hookEventName: EVENTS[hook], additionalContext: outcome.text } });
  }
  return answer(undefined);
}
