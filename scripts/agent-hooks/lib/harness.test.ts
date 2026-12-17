import { describe, expect, it } from "vitest";
import { parseInput, patchFiles, render, type HookName, type Outcome } from "./harness.ts";

const env = { CLAUDE_PROJECT_DIR: "/work/shipwake" };
const deny: Outcome = { kind: "deny", reason: "pushing to main is the owner's" };
const allow: Outcome = { kind: "allow" };
const feedback: Outcome = { kind: "feedback", message: "ESLint errors remain" };
const context: Outcome = { kind: "context", text: "no customer denylist" };
const hookOutput = (stdout: string) =>
  (JSON.parse(stdout) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } })
    .hookSpecificOutput;

describe("Claude Code", () => {
  const claude = (hook: HookName, raw: Record<string, unknown>) => parseInput("claude", hook, raw, env);

  it("reads Bash, file tools and Stop payloads", () => {
    expect(
      claude("guard-bash", {
        hook_event_name: "PreToolUse",
        cwd: "/work/shipwake/backend",
        tool_name: "Bash",
        tool_input: { command: "git push origin main" },
      }),
    ).toEqual({ cwd: "/work/shipwake/backend", command: "git push origin main", files: [], stopActive: false });
    expect(
      claude("guard-paths", {
        cwd: "/work/shipwake",
        tool_name: "Write",
        tool_input: { file_path: "backend/src/cli/main.ts" },
      }).files,
    ).toEqual(["/work/shipwake/backend/src/cli/main.ts"]);
    expect(
      claude("guard-paths", { cwd: "/w", tool_name: "NotebookEdit", tool_input: { notebook_path: "/w/n.ipynb" } })
        .files,
    ).toEqual(["/w/n.ipynb"]);
    expect(claude("stop-check", { hook_event_name: "Stop", stop_hook_active: true }).stopActive).toBe(true);
    expect(claude("denylist-notice", { hook_event_name: "SessionStart" }).cwd).toBe("/work/shipwake");
  });

  it("blocks with exit code 2 and the reason on stderr", () => {
    expect(render("claude", "guard-bash", deny)).toEqual({
      stdout: "",
      stderr: "guard-bash: pushing to main is the owner's\n",
      exitCode: 2,
    });
    expect(render("claude", "stop-check", feedback).exitCode).toBe(2);
    expect(render("claude", "guard-paths", allow)).toEqual({ stdout: "", stderr: "", exitCode: 0 });
  });

  it("adds context through hookSpecificOutput", () => {
    expect(JSON.parse(render("claude", "denylist-notice", context).stdout)).toEqual({
      hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: "no customer denylist" },
    });
    expect(hookOutput(render("claude", "fmt-lint-on-edit", context).stdout).hookEventName).toBe("PostToolUse");
  });
});

describe("Codex", () => {
  const patch = [
    "*** Begin Patch",
    "*** Update File: backend/src/db/schema.ts",
    "@@",
    "-old",
    "+new",
    "*** Add File: frontend/src/components/ui/new.tsx",
    "+export {};",
    "*** Delete File: scripts/old.ts",
    "*** Update File: shared/src/a.ts",
    "*** Move to: shared/src/b.ts",
    "*** End Patch",
  ].join("\n");

  it("reads the files of an apply_patch envelope", () => {
    expect(patchFiles(patch)).toEqual([
      "backend/src/db/schema.ts",
      "frontend/src/components/ui/new.tsx",
      "scripts/old.ts",
      "shared/src/a.ts",
      "shared/src/b.ts",
    ]);
    const raw = {
      hook_event_name: "PreToolUse",
      cwd: "/work/shipwake",
      tool_name: "apply_patch",
      tool_input: { command: patch },
    };
    expect(parseInput("codex", "guard-paths", raw, {}).files).toContain(
      "/work/shipwake/frontend/src/components/ui/new.tsx",
    );
    expect(parseInput("codex", "guard-paths", raw, {}).files).toContain("/work/shipwake/scripts/old.ts");
  });

  it("formats only the files a patch keeps", () => {
    const raw = { hook_event_name: "PostToolUse", cwd: "/w", tool_name: "apply_patch", tool_input: { command: patch } };
    expect(parseInput("codex", "fmt-lint-on-edit", raw, {}).files).not.toContain("/w/scripts/old.ts");
  });

  it("reads Bash and Stop payloads", () => {
    const bash = {
      hook_event_name: "PreToolUse",
      cwd: "/w",
      tool_name: "Bash",
      tool_input: { command: "gh pr merge 3" },
    };
    expect(parseInput("codex", "guard-bash", bash, {}).command).toBe("gh pr merge 3");
    expect(
      parseInput("codex", "stop-check", { hook_event_name: "Stop", cwd: "/w", stop_hook_active: true }, {}).stopActive,
    ).toBe(true);
  });

  it("answers like Claude Code: exit code 2 to block, hookSpecificOutput for context", () => {
    expect(render("codex", "guard-paths", deny)).toMatchObject({ exitCode: 2, stdout: "" });
    expect(render("codex", "fmt-lint-on-edit", feedback)).toMatchObject({ exitCode: 2 });
    expect(render("codex", "stop-check", allow)).toEqual({ stdout: "", stderr: "", exitCode: 0 });
    expect(hookOutput(render("codex", "denylist-notice", context).stdout).additionalContext).toBe(
      "no customer denylist",
    );
  });
});

describe("Cursor", () => {
  const roots = { workspace_roots: ["/work/shipwake"], cursor_version: "2.0.0" };

  it("reads beforeShellExecution, preToolUse, afterFileEdit and stop payloads", () => {
    const shell = {
      ...roots,
      hook_event_name: "beforeShellExecution",
      command: "gh auth switch",
      cwd: "/work/shipwake",
    };
    expect(parseInput("cursor", "guard-bash", shell, {})).toEqual({
      cwd: "/work/shipwake",
      command: "gh auth switch",
      files: [],
      stopActive: false,
    });
    const write = {
      ...roots,
      hook_event_name: "preToolUse",
      tool_name: "Write",
      tool_input: { file_path: "backend/src/cli/main.ts" },
    };
    expect(parseInput("cursor", "guard-paths", write, {}).files).toEqual(["/work/shipwake/backend/src/cli/main.ts"]);
    const edited = {
      ...roots,
      hook_event_name: "afterFileEdit",
      file_path: "/work/shipwake/backend/src/a.ts",
      edits: [],
    };
    expect(parseInput("cursor", "fmt-lint-on-edit", edited, {}).files).toEqual(["/work/shipwake/backend/src/a.ts"]);
    expect(
      parseInput("cursor", "stop-check", { ...roots, hook_event_name: "stop", status: "completed", loop_count: 0 }, {}),
    ).toMatchObject({
      cwd: "/work/shipwake",
      stopActive: false,
    });
    expect(
      parseInput("cursor", "stop-check", { ...roots, hook_event_name: "stop", loop_count: 1 }, {}).stopActive,
    ).toBe(true);
  });

  it("always answers permission hooks with JSON", () => {
    expect(JSON.parse(render("cursor", "guard-bash", allow).stdout)).toEqual({ permission: "allow" });
    expect(render("cursor", "guard-paths", deny)).toEqual({
      stdout: JSON.stringify({
        permission: "deny",
        user_message: "guard-paths: pushing to main is the owner's",
        agent_message: "guard-paths: pushing to main is the owner's",
      }),
      stderr: "",
      exitCode: 0,
    });
  });

  it("continues with a follow-up at stop and adds context elsewhere", () => {
    expect(JSON.parse(render("cursor", "stop-check", feedback).stdout)).toEqual({
      followup_message: "stop-check: ESLint errors remain",
    });
    expect(render("cursor", "stop-check", allow).stdout).toBe("");
    expect(JSON.parse(render("cursor", "denylist-notice", context, "sessionStart").stdout)).toEqual({
      additional_context: "no customer denylist",
    });
    expect(JSON.parse(render("cursor", "fmt-lint-on-edit", feedback, "postToolUse").stdout)).toEqual({
      additional_context: "fmt-lint-on-edit: ESLint errors remain",
    });
    expect(render("cursor", "fmt-lint-on-edit", feedback, "afterFileEdit").stdout).toBe("");
  });
});
