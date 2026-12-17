import { describe, expect, it } from "vitest";
import { planEdit, planStop } from "./checks.ts";

describe("planEdit", () => {
  it("formats and lints a workspace file", () => {
    expect(planEdit("backend/src/services/tasks.ts")).toEqual({
      prettier: true,
      eslint: true,
      entrySchema: false,
      migrationReminder: false,
    });
  });

  it("formats without linting what ESLint does not cover", () => {
    expect(planEdit("docs/agents/decisions.md")).toMatchObject({ prettier: true, eslint: false });
    expect(planEdit("frontend/src/index.css")).toMatchObject({ prettier: true, eslint: false });
    expect(planEdit("skills/shipwake-record/SKILL.md")).toMatchObject({ prettier: true, eslint: false });
  });

  it("lints the tooling and root config files", () => {
    expect(planEdit("scripts/agent-hooks/guard-bash.ts")).toMatchObject({ eslint: true });
    expect(planEdit("scripts/scan-leaks.ts")).toMatchObject({ eslint: true });
    expect(planEdit("eslint.config.js")).toMatchObject({ eslint: true });
  });

  it("does nothing for other files", () => {
    expect(planEdit("shipwake")).toMatchObject({ prettier: false, eslint: false });
    expect(planEdit("frontend/public/logo.svg")).toMatchObject({ prettier: false, eslint: false });
  });

  it("checks the entry schema and reminds of migrations", () => {
    expect(planEdit("shared/src/entry.ts").entrySchema).toBe(true);
    expect(planEdit("backend/src/db/schema.ts").migrationReminder).toBe(true);
  });
});

describe("planStop", () => {
  it("skips when no TypeScript file changed", () => {
    expect(planStop([])).toBeUndefined();
    expect(planStop(["README.md", "docs/agents/decisions.md", "frontend/src/index.css"])).toBeUndefined();
  });

  it("checks the frontend only for a frontend change", () => {
    expect(planStop(["frontend/src/routes/index.tsx"])).toEqual({
      typecheck: [["run", "typecheck", "-w", "@shipwake/frontend"]],
      vitest: [{ dir: "frontend", files: ["frontend/src/routes/index.tsx"] }],
    });
  });

  it("typechecks the frontend too for a backend change (AppType)", () => {
    const plan = planStop(["backend/src/server/app.ts"]);
    expect(plan?.typecheck).toEqual([
      ["run", "typecheck", "-w", "@shipwake/backend"],
      ["run", "typecheck", "-w", "@shipwake/frontend"],
    ]);
    expect(plan?.vitest.map((v) => v.dir)).toEqual(["backend"]);
  });

  it("checks every workspace for a shared change", () => {
    const plan = planStop(["shared/src/entry.ts"]);
    expect(plan?.typecheck).toHaveLength(3);
    expect(plan?.vitest.map((v) => v.dir)).toEqual(["backend", "frontend"]);
  });

  it("checks the tooling with the root tsconfig and Vitest", () => {
    expect(planStop(["scripts/agent-hooks/guard-bash.ts", "scripts/scan-leaks.ts"])).toEqual({
      typecheck: [["run", "typecheck:tooling"]],
      vitest: [{ dir: ".", files: ["scripts/agent-hooks/guard-bash.ts", "scripts/scan-leaks.ts"] }],
    });
  });
});
