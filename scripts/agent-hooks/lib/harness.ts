// One implementation of the agent hooks, several harnesses. Each harness (Claude Code, Codex, Cursor) sends its own
// JSON on stdin and expects its own answer; this file turns its input into a HookInput and an Outcome into its
// answer, as pure functions. The hooks themselves (../*.ts) only see HookInput and return an Outcome.
import { isAbsolute, resolve } from "node:path";

export type Harness = "claude" | "codex" | "cursor";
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
  if (value === undefined || value === "claude" || value === "codex" || value === "cursor") return value ?? "claude";
  throw new Error(`unknown harness "${value}" (claude, codex or cursor)`);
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
  const roots = Array.isArray(raw.workspace_roots) ? raw.workspace_roots.filter((r) => typeof r === "string") : [];
  const cwd =
    str(raw.cwd) ??
    str(toolInput.working_directory) ??
    (harness === "claude" ? env.CLAUDE_PROJECT_DIR : undefined) ??
    roots[0] ??
    env.PWD ??
    ".";
  const absolute = (files: (string | undefined)[]) =>
    files.filter((f): f is string => f !== undefined).map((f) => (isAbsolute(f) ? f : resolve(cwd, f)));

  let command: string | undefined;
  let files: string[];
  let stopActive = raw.stop_hook_active === true;
  if (harness === "cursor") {
    // beforeShellExecution sends `command` at the top level; preToolUse and afterFileEdit send the file.
    command = str(raw.command) ?? str(toolInput.command);
    files = absolute([str(raw.file_path) ?? toolFile(toolInput)]);
    stopActive = typeof raw.loop_count === "number" && raw.loop_count > 0;
  } else if (harness === "codex" && raw.tool_name === "apply_patch") {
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
 * Cursor reads JSON on stdout only: permission hooks must always answer, stop continues with a follow-up message.
 */
export function render(harness: Harness, hook: HookName, outcome: Outcome, event?: string): Answer {
  if (harness !== "cursor") {
    if (outcome.kind === "deny") return answer(undefined, 2, `${hook}: ${outcome.reason}\n`);
    if (outcome.kind === "feedback") return answer(undefined, 2, `${hook}: ${outcome.message}\n`);
    if (outcome.kind === "context") {
      return answer({ hookSpecificOutput: { hookEventName: EVENTS[hook], additionalContext: outcome.text } });
    }
    return answer(undefined);
  }
  const permissionHook = hook === "guard-bash" || hook === "guard-paths";
  if (outcome.kind === "deny") {
    return answer({
      permission: "deny",
      user_message: `${hook}: ${outcome.reason}`,
      agent_message: `${hook}: ${outcome.reason}`,
    });
  }
  if (outcome.kind === "allow") return answer(permissionHook ? { permission: "allow" } : undefined);
  const text = outcome.kind === "feedback" ? `${hook}: ${outcome.message}` : outcome.text;
  if (hook === "stop-check") return answer({ followup_message: text });
  // afterFileEdit has no way to reach the agent; postToolUse and sessionStart take additional_context.
  if (event === "afterFileEdit") return answer(undefined);
  return answer({ additional_context: text });
}
