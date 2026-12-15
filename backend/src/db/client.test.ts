import { sql } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { openDb, type Db } from "./client.ts";

describe("openDb", () => {
  let db: Db | undefined;
  afterEach(() => db?.$client.close());

  it("runs queries through Drizzle on node:sqlite, with FTS5", async () => {
    db = openDb(":memory:");
    db.$client.exec("CREATE VIRTUAL TABLE notes_fts USING fts5(body, tokenize = 'unicode61 remove_diacritics 2')");
    db.$client.exec("INSERT INTO notes_fts (body) VALUES ('Café webhooks'), ('cart totals')");
    const rows = await db.all<{ body: string }>(sql`SELECT body FROM notes_fts WHERE notes_fts MATCH ${"cafe"}`);
    expect(rows).toEqual([{ body: "Café webhooks" }]);
  });
});
