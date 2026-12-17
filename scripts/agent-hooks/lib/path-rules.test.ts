import { describe, expect, it } from "vitest";
import { checkPath, type PathContext } from "./path-rules.ts";

const ctx: PathContext = {
  projectRoot: "/work/shipwake",
  home: "/home/dev",
  configHome: "/home/dev/.config",
  dataHome: "/home/dev/.local/share",
};

describe("guard-paths", () => {
  it.each([
    ["/work/shipwake/frontend/src/components/ui/button.tsx", "npx shadcn@latest add"],
    ["/work/shipwake/frontend/src/routeTree.gen.ts", "TanStack Router"],
    ["/work/shipwake/schema/entry.schema.json", "npm run shipwake -- schema"],
    ["/work/shipwake/backend/src/db/migrations/20260101_init/migration.sql", "db:generate"],
    ["/work/shipwake/package-lock.json", "npm install"],
    ["/work/shipwake/.dev/shipwake.db", "Shipwake CLI"],
    ["/tmp/x/shipwake.db-wal", "Shipwake CLI"],
    ["/work/shipwake/data.db-shm", "Shipwake CLI"],
    ["/work/shipwake/.env", "secrets"],
    ["/work/shipwake/backend/.env.local", "secrets"],
    ["/work/shipwake/config.toml", "~/.config/shipwake"],
    ["/work/shipwake/.git/hooks/pre-commit", "git commands"],
    ["/work/shipwake/.git", "git commands"],
    ["/home/dev/code/other/.git/config", "git commands"],
    ["/work/shipwake/.claude/settings.local.json", "human's own override"],
    ["/home/dev/.config/shipwake/config.toml", "Shipwake CLI"],
    ["/home/dev/.local/share/shipwake/shipwake.json", "Shipwake CLI"],
    ["/home/dev/code/shipwake/.git/shipwake-denylist.txt", "denylist"],
    ["/home/dev/.claude/skills/shipwake-record/SKILL.md", "skills/shipwake-*"],
    ["/home/dev/.agents/skills/shipwake-recall/SKILL.md", "skills/shipwake-*"],
  ])("blocks %s", (file, hint) => {
    expect(checkPath(file, ctx)).toContain(hint);
  });

  it.each([
    "/work/shipwake/frontend/src/components/task-card.tsx",
    "/work/shipwake/frontend/src/routes/index.tsx",
    "/work/shipwake/backend/src/db/schema.ts",
    "/work/shipwake/shared/src/entry.ts",
    "/work/shipwake/examples/config.example.toml",
    "/work/shipwake/skills/shipwake-record/SKILL.md",
    "/work/shipwake/.claude/settings.json",
    "/work/shipwake/.claude/hooks/guard-bash.ts",
    "/work/shipwake/.github/workflows/ci.yml",
    "/work/shipwake/.gitignore",
    "/work/shipwake/docs/agents/decisions.md",
    "/work/shipwake/backend/src/srcfile.ts",
    "/home/dev/.config/other/config.toml",
    "/home/dev/.claude/skills/shadcn/SKILL.md",
    "/home/dev/notes/src/x.ts",
    "/tmp/scratch/package.json",
  ])("allows %s", (file) => {
    expect(checkPath(file, ctx)).toBeUndefined();
  });
});
