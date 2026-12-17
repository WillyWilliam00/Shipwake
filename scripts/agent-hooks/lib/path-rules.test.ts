import { describe, expect, it } from "vitest";
import { checkPath, type PathContext } from "./path-rules.ts";

const ctx: PathContext = {
  projectRoot: "/work/devlog",
  home: "/home/dev",
  configHome: "/home/dev/.config",
  dataHome: "/home/dev/.local/share",
};

describe("guard-paths", () => {
  it.each([
    ["/work/devlog/src/cli.ts", "old implementation"],
    ["/work/devlog/web/app.js", "old implementation"],
    ["/work/devlog/tests/cli.test.ts", "old implementation"],
    ["/work/devlog/frontend/src/components/ui/button.tsx", "npx shadcn@latest add"],
    ["/work/devlog/frontend/src/routeTree.gen.ts", "TanStack Router"],
    ["/work/devlog/schema/entry.schema.json", "npm run devlog -- schema"],
    ["/work/devlog/backend/src/db/migrations/20260101_init/migration.sql", "db:generate"],
    ["/work/devlog/package-lock.json", "npm install"],
    ["/work/devlog/.dev/devlog.db", "devlog CLI"],
    ["/tmp/x/devlog.db-wal", "devlog CLI"],
    ["/work/devlog/data.db-shm", "devlog CLI"],
    ["/work/devlog/.env", "secrets"],
    ["/work/devlog/backend/.env.local", "secrets"],
    ["/work/devlog/config.toml", "~/.config/devlog"],
    ["/work/devlog/.git/hooks/pre-commit", "git commands"],
    ["/work/devlog/.git", "git commands"],
    ["/home/dev/code/other/.git/config", "git commands"],
    ["/work/devlog/.claude/settings.local.json", "human's own override"],
    ["/home/dev/.config/devlog/config.toml", "devlog CLI"],
    ["/home/dev/.local/share/devlog/devlog.json", "devlog CLI"],
    ["/home/dev/code/devlog/.git/devlog-denylist.txt", "denylist"],
    ["/home/dev/.claude/skills/devlog-record/SKILL.md", "skills/devlog-*"],
    ["/home/dev/.agents/skills/devlog-recall/SKILL.md", "skills/devlog-*"],
  ])("blocks %s", (file, hint) => {
    expect(checkPath(file, ctx)).toContain(hint);
  });

  it.each([
    "/work/devlog/frontend/src/components/task-card.tsx",
    "/work/devlog/frontend/src/routes/index.tsx",
    "/work/devlog/backend/src/db/schema.ts",
    "/work/devlog/shared/src/entry.ts",
    "/work/devlog/examples/config.example.toml",
    "/work/devlog/skills/devlog-record/SKILL.md",
    "/work/devlog/.claude/settings.json",
    "/work/devlog/.claude/hooks/guard-bash.ts",
    "/work/devlog/.github/workflows/ci.yml",
    "/work/devlog/.gitignore",
    "/work/devlog/docs/agents/decisions.md",
    "/work/devlog/backend/src/srcfile.ts",
    "/home/dev/.config/other/config.toml",
    "/home/dev/.claude/skills/shadcn/SKILL.md",
    "/home/dev/notes/src/x.ts",
    "/tmp/scratch/package.json",
  ])("allows %s", (file) => {
    expect(checkPath(file, ctx)).toBeUndefined();
  });
});
