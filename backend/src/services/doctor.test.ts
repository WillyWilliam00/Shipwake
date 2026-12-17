import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { closeDb, openDb } from "../db/client.ts";
import { repos, sources } from "../db/schema.ts";
import { entry, tempDir } from "../test-helpers.ts";
import { dataChecks } from "./doctor.ts";
import { add } from "./entries.ts";

describe("doctor's data checks", () => {
  it("warns about repositories awaiting approval and tasks holding several tickets", () => {
    const path = join(tempDir(), "shipwake.db");
    const db = openDb(path);
    add(db, entry({ ticket: "API-1 API-2" }));
    db.insert(repos).values({ name: "newco/tool", state: "pending-approval" }).run();
    db.insert(sources)
      .values([
        { repo: "newco/tool", kind: "pr", ref: "3" },
        { repo: "newco/tool", kind: "commit", ref: "def456" },
      ])
      .run();
    closeDb(db);
    const checks = Object.fromEntries(dataChecks(path).map((c) => [c.id, c]));
    expect(checks.repos).toMatchObject({ ok: false, needs: "human", required: false });
    expect(checks.repos.detail).toMatch(/newco\/tool \(1 PRs, 1 commits\)/);
    expect(checks.tickets).toMatchObject({ ok: false, required: false });
    expect(checks.tickets.fix).toMatch(/shipwake task split 1/);
  });

  it("reports a database whose schema is older than this Shipwake", () => {
    const path = join(tempDir(), "old.db");
    closeDb(openDb(path, { migrate: false }));
    expect(dataChecks(path)).toEqual([
      expect.objectContaining({ id: "schema", ok: false, fix: "shipwake migrate" }) as unknown,
    ]);
  });
});
