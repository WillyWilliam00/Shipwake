// Agent hook when the agent finishes: typecheck the touched workspaces and run `vitest related` on the TypeScript
// files changed since the branch left main. Failures keep the agent working with the errors. Never loops: when the
// harness says the stop hook already continued the agent, it lets the agent stop. A run that passed is
// remembered (by a hash of the changed files) so that an unchanged worktree is not checked again.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { mergeBaseWithMain } from "../lib/git.ts";
import { planStop } from "./lib/checks.ts";
import { git, runAgentHook } from "./lib/io.ts";

const MAX_OUTPUT = 4000;

runAgentHook("stop-check", ({ cwd, stopActive }) => {
  const allow = { kind: "allow" } as const;
  if (stopActive) return allow;
  const root = git(["rev-parse", "--show-toplevel"], cwd);
  if (root === undefined) return allow;
  const base = mergeBaseWithMain(root);
  if (base === undefined) return allow;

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
  if (plan === undefined) return allow;

  const hash = createHash("sha256").update(base);
  for (const f of changed) hash.update(f).update(readFileSync(join(root, f)));
  const digest = hash.digest("hex");
  const stamp = resolve(
    root,
    git(["rev-parse", "--git-path", "shipwake-stop-check"], root) ?? ".git/shipwake-stop-check",
  );
  if (existsSync(stamp) && readFileSync(stamp, "utf8") === digest) return allow;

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
    return {
      kind: "feedback",
      message: `the typecheck or the tests fail on your changes; fix them before finishing:\n\n${failures.join("\n\n")}`,
    };
  }
  writeFileSync(stamp, digest);
  return allow;
});
