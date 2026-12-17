import { describe, expect, it } from "vitest";
import { checkBash, type BashContext } from "./bash-rules.ts";

const ROOT = "/work/shipwake";
const ctx = (branch = "feature/x", scripts: Record<string, string> = {}): BashContext => ({
  cwd: ROOT,
  home: "/home/dev",
  tmpDirs: ["/tmp", "/private/tmp"],
  worktreeRoot: ROOT,
  currentBranch: () => branch,
  npmScripts: (name) => (scripts[name] === undefined ? [] : [scripts[name]]),
});

const blocked = (command: string, context = ctx()) => expect(checkBash(command, context), command).toBeDefined();
const allowed = (command: string, context = ctx()) => expect(checkBash(command, context), command).toBeUndefined();

describe("gh and tailscale accounts", () => {
  it.each([
    "gh auth switch",
    "gh auth login --web",
    "gh auth logout -u someone",
    "gh auth refresh -s repo",
    "cd /tmp && gh auth switch --user other",
    'bash -c "gh auth switch"',
    "sudo tailscale up",
    "tailscale down",
    "tailscale login",
    "tailscale logout",
    "tailscale --socket=/run/ts.sock up",
    "echo $(gh auth switch)",
  ])("blocks %s", (command) => blocked(command));

  it.each([
    'GH_TOKEN="$(gh auth token --user someone)" gh pr view 3',
    "gh auth status",
    "gh auth token",
    "tailscale status",
    "tailscale ip -4",
    "echo gh auth switch",
  ])("allows %s", (command) => allowed(command));
});

describe("pushes", () => {
  it.each([
    "git push origin main",
    "git push origin HEAD:main",
    "git push origin feature:refs/heads/main",
    "git push -u origin feature:main",
    "git push --all",
    "git push --force",
    "git push -f origin feature",
    "git push origin +feature",
    "git push --force origin feature",
    "git push --mirror",
    "git -C ../other push origin main",
    "git push --force-with-lease origin main",
    "git push origin :main",
  ])("blocks %s", (command) => blocked(command));

  it("blocks a bare push from main", () => {
    blocked("git push", ctx("main"));
    blocked("git push origin", ctx("main"));
    blocked("git push origin HEAD", ctx("main"));
  });

  it.each([
    "git push",
    "git push -u origin feature/x",
    "git push origin HEAD",
    "git push --force-with-lease",
    "git push --force-with-lease=feature/x origin feature/x",
    "git push origin main:feature/y",
    "git push --tags",
  ])("allows %s", (command) => allowed(command));
});

describe("git hooks", () => {
  it.each([
    "git commit --no-verify -m 'x'",
    "git commit -n -m x",
    "git commit -anm x",
    "git push --no-verify",
    "LEFTHOOK=0 git commit -m x",
    "export LEFTHOOK=0",
    "git -c core.hooksPath=/dev/null commit -m x",
    "git config core.hooksPath .nohooks",
    "npx lefthook uninstall",
  ])("blocks %s", (command) => blocked(command));

  it.each([
    "git commit -m 'no-verify is mentioned -n here'",
    "git commit -m -n",
    "git config --get core.hooksPath",
    "git push -n",
    "npx lefthook install",
  ])("allows %s", (command) => allowed(command));
});

describe("merges and repository settings", () => {
  it.each([
    "gh pr merge 16 --rebase",
    'GH_TOKEN="$(gh auth token --user x)" gh pr merge 16',
    "gh repo edit --default-branch dev",
    "gh repo delete owner/shipwake --yes",
    "gh repo rename other",
    "gh repo archive",
    "gh secret set NAME",
    "gh api -X PATCH repos/owner/shipwake -f visibility=private",
    "gh api --method DELETE /repos/owner/shipwake/branches/main/protection",
    "gh api --method=PUT repos/owner/shipwake/pulls/3/merge",
    "gh api -XDELETE repos/owner/shipwake",
  ])("blocks %s", (command) => blocked(command));

  it.each([
    "gh pr view 16",
    "gh pr create --fill",
    "gh pr checks 16",
    "gh repo view",
    "gh api repos/owner/shipwake/pulls/16/comments",
    "gh api -X POST repos/owner/shipwake/issues/16/comments -f body=hi",
    "gh api --method DELETE user/keys/1",
  ])("allows %s", (command) => allowed(command));
});

describe("drizzle-kit push", () => {
  const scripts = ctx("feature/x", { "db:push": "drizzle-kit push --force", "db:generate": "drizzle-kit generate" });
  it.each([
    "npx drizzle-kit push",
    "cd backend && npx drizzle-kit push",
    "npm exec -- drizzle-kit push",
    "./node_modules/.bin/drizzle-kit push --config backend/drizzle.config.ts",
    "npm run db:push",
    "npm run db:push -w @shipwake/backend",
    "npm -w @shipwake/backend run db:push",
  ])("blocks %s", (command) => blocked(command, scripts));

  it.each([
    "npx drizzle-kit generate",
    "npm run db:generate -w @shipwake/backend",
    "npx drizzle-kit migrate",
    "npm run unknown",
  ])("allows %s", (command) => allowed(command, scripts));
});

describe("sqlite3 writes", () => {
  it.each([
    'sqlite3 ~/.local/share/shipwake/shipwake.db "DELETE FROM tasks"',
    'sqlite3 /home/dev/.local/share/shipwake/shipwake.db "update tasks set title = 1"',
    "sqlite3 shipwake.db 'DROP TABLE tasks'",
    'sqlite3 -cmd "PRAGMA user_version = 3" data.db ".tables"',
    "sqlite3 data.db <<'EOF'\nINSERT INTO tasks VALUES (1);\nEOF",
    'echo "ALTER TABLE x ADD y" | sqlite3 data.db',
    "sqlite3 data.db < change.sql",
    "sqlite3 data.db 'VACUUM INTO \"/home/dev/copy.db\"'",
    'sqlite3 "$DB" "DELETE FROM tasks"',
  ])("blocks %s", (command) => blocked(command));

  it.each([
    'sqlite3 ~/.local/share/shipwake/shipwake.db "SELECT count(*) FROM tasks"',
    "sqlite3 data.db .schema",
    'sqlite3 .dev/shipwake.db "DELETE FROM tasks"',
    'sqlite3 /work/shipwake/.dev/data/x.db "DROP TABLE tasks"',
    'sqlite3 /tmp/shipwake-test/x.db "CREATE TABLE t (a)"',
    'sqlite3 -readonly ~/.local/share/shipwake/shipwake.db "DELETE FROM tasks"',
    'sqlite3 :memory: "CREATE TABLE t (a)"',
    "sqlite3 /tmp/x.db <<'EOF'\nINSERT INTO t VALUES (1);\nEOF",
  ])("allows %s", (command) => allowed(command));
});

describe("rm -r", () => {
  it.each([
    "rm -rf /",
    "rm -rf ~",
    "rm -rf $HOME",
    "rm -r -f /home/dev/projects",
    "rm -fr ../other-worktree",
    "rm --recursive /etc/thing",
    "rm -Rf .",
    "rm -rf /work/shipwake",
    "rm -rf .git",
    "rm -rf .git/hooks",
    "rm -rf ./*",
    "rm -rf /tmp",
    "rm -rf /tmp/*",
    'rm -rf "$BUILD_DIR/"',
    "rm -rf $(cat list)",
    "cd .. && rm -rf shipwake",
    "rm -rf node_modules /var/data",
    "sudo rm -rf /opt/x",
    "find . -name x | xargs rm -rf /usr/lib",
  ])("blocks %s", (command) => blocked(command));

  it.each([
    "rm -rf node_modules",
    "rm -rf frontend/dist coverage",
    "rm -rf ./dist/*",
    "rm -rf build*",
    "rm -rf /tmp/shipwake-test",
    "rm -rf $TMPDIR/shipwake-x",
    "rm -rf /work/shipwake/.dev",
    "rm file.txt ../outside.txt",
    "rm -f /etc/whatever",
    "cd frontend && rm -rf dist",
    "rm -rf -- -weird-name",
  ])("allows %s", (command) => allowed(command));

  it("allows only the temp folder outside a git repository", () => {
    const outside = { ...ctx(), worktreeRoot: undefined, cwd: "/srv" };
    blocked("rm -rf data", outside);
    allowed("rm -rf /tmp/x", outside);
  });
});

describe("the customer denylist", () => {
  it.each([
    'cat "$(git rev-parse --git-common-dir)/shipwake-denylist.txt"',
    "cp examples/denylist.example.txt .git/shipwake-denylist.txt",
    "echo acme >> /work/shipwake/.git/shipwake-denylist.txt",
    "grep -i x ../.git/shipwake-denylist.txt",
  ])("blocks %s", (command) => blocked(command));

  it.each(["cat examples/denylist.example.txt", "npm run scan-leaks -- --staged", "grep -rn shipwake-denylist docs"])(
    "allows %s",
    (command) => allowed(command),
  );
});

describe("plain commands", () => {
  it.each([
    "npm test",
    "ls -la",
    "git status",
    "git log --oneline -5",
    "",
    "# a comment only",
    "npm run lint && npm run typecheck",
  ])("allows %s", (command) => allowed(command));
});
