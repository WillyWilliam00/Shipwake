import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { closeDb, migrateDb, openDb, pendingMigrations, schemaVersion, type Db } from "./client.ts";
import { tasks } from "./schema.ts";

describe("openDb", () => {
  let db: Db | undefined;
  let dir: string | undefined;
  afterEach(() => {
    if (db) closeDb(db);
    if (dir) rmSync(dir, { recursive: true, force: true });
    db = dir = undefined;
  });

  it("migrates a fresh database: every table, and FTS5 kept in sync by triggers", () => {
    db = openDb(":memory:");
    expect(pendingMigrations(db)).toEqual([]);
    expect(schemaVersion(db)).toBe(4);
    db.insert(tasks)
      .values({ repo: "acme/shop", key: "SHOP-1", title: "Café webhooks", summary: "Webhooks for the café." })
      .run();
    const match = (q: string) =>
      db!.all<{ id: number }>(sql`SELECT rowid AS id FROM tasks_fts WHERE tasks_fts MATCH ${q}`);
    expect(match("cafe")).toEqual([{ id: 1 }]);
    db.update(tasks).set({ title: "Cart totals" }).run();
    expect(match("cafe")).toEqual([{ id: 1 }]); // still in the summary
    expect(match("totals")).toEqual([{ id: 1 }]);
    db.delete(tasks).run();
    expect(match("totals")).toEqual([]);
  });

  it("uses WAL on a file and backs the database up before migrating one that already ran migrations", () => {
    dir = mkdtempSync(join(tmpdir(), "shipwake-db-"));
    const path = join(dir, "shipwake.db");
    db = openDb(path);
    expect(db.get<{ journal_mode: string }>(sql`PRAGMA journal_mode`)?.journal_mode).toBe("wal");
    expect(db.get<{ foreign_keys: number }>(sql`PRAGMA foreign_keys`)?.foreign_keys).toBe(1);
    expect(migrateDb(db, path)).toEqual({ applied: [] });
    // pretend the last migration (collect_runs.first_collect_days) has not run yet
    db.run(sql`DELETE FROM __drizzle_migrations WHERE id = (SELECT max(id) FROM __drizzle_migrations)`);
    db.run(sql`ALTER TABLE collect_runs DROP COLUMN first_collect_days`);
    expect(pendingMigrations(db)).toHaveLength(1);
    const r = migrateDb(db, path);
    expect(r.applied).toHaveLength(1);
    expect(r.backup && existsSync(r.backup)).toBe(true);
    expect(readdirSync(dir).some((f) => f.startsWith("shipwake.db.bak-3-"))).toBe(true);
  });
});
