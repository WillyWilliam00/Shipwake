// Claude Code Stop hook: before the agent finishes, typecheck the touched workspaces and run `vitest related` on the
// TypeScript files changed since the branch left main. Failures keep the agent working (exit 2) with the errors.
// Never loops: when Claude Code says the stop hook is already active, it lets the agent stop. A run that passed is
// remembered (by a hash of the changed files) so that an unchanged worktree is not checked again.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { mergeBaseWithMain } from "../../scripts/lib/git.ts";
import { planStop } from "./lib/checks.ts";
import { feedBack, git, projectDir, readHookInput, runHook } from "./lib/io.ts";

const HOOK = "stop-check";
const MAX_OUTPUT = 4000;

runHook(HOOK, () => {
  const input = readHookInput();
  if (input.stop_hook_active) return;
  const root = git(["rev-parse", "--show-toplevel"], projectDir(input));
  if (root === undefined) return;
  const base = mergeBaseWithMain(root);
  if (base === undefined) return;

  const lines = (text: string | undefined) => (text ?? "").split("\n").filter(Boolean);
  const changed = [
    ...new Set([
      ...lines(git(["diff", "--name-only", base], root)),
      ...lines(git(["ls-files", "--others", "--exclude-standard"], root)),
    ]),
  ]
    .filter((f) => existsSync(join(root, f)))
    .sort();
  const plan = planStop(changed);
  if (plan === undefined) return;

  const hash = createHash("sha256").update(base);
  for (const f of changed) hash.update(f).update(readFileSync(join(root, f)));
  const digest = hash.digest("hex");
  const stamp = resolve(root, git(["rev-parse", "--git-path", "devlog-stop-check"], root) ?? ".git/devlog-stop-check");
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === digest) return;

  const failures: string[] = [];
  const run = (label: string, command: string, args: string[], cwd: string) => {
    const result = spawnSync(command, args, {
      cwd,
      encoding: "utf8",
      env: { ...process.env, CI: "1", FORCE_COLOR: "0" },
    });
    // eslint-disable-next-line no-control-regex -- strips the colours tsc prints
    const output = `${result.stdout}${result.stderr}`.replace(/\x1b\[[0-9;]*m/g, "").trim();
    if (result.status !== 0) failures.push(`$ ${label}\n${output.slice(-MAX_OUTPUT)}`);
  };
  for (const args of plan.typecheck) run(`npm ${args.join(" ")}`, "npm", args, root);
  for (const { dir, files } of plan.vitest) {
    const vitest = join(root, "node_modules", ".bin", "vitest");
    const paths = files.map((f) => join(root, f));
    run(`vitest related (${dir})`, vitest, ["related", "--run", "--passWithNoTests", ...paths], join(root, dir));
  }

  if (failures.length > 0) {
    feedBack(
      HOOK,
      `the typecheck or the tests fail on your changes; fix them before finishing:\n\n${failures.join("\n\n")}`,
    );
  }
  writeFileSync(stamp, digest);
});
