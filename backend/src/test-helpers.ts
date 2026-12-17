// Shared by the tests: invented data, in-memory databases and temporary folders that are always removed.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Entry } from "@shipwake/shared";
import { count, type SQL } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { afterAll, afterEach } from "vitest";
import { closeDb, openDb, type Conn, type Db } from "./db/client.ts";
import type { Identity } from "./system/tailscale.ts";

const open: Db[] = [];
afterEach(() => {
  for (const db of open.splice(0)) closeDb(db);
});

/** A migrated in-memory database, closed after the test. */
export function memoryDb(): Db {
  const db = openDb(":memory:");
  open.push(db);
  return db;
}

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A new folder under the OS temp dir, removed once the test file is done. */
export function tempDir(prefix = "shipwake-test-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

type EntryTask = Entry["task"];

/** An invented entry: ticket SHOP-1 in acme/shop, one PR, two technologies and a learning. */
export function entry(overrides: Partial<EntryTask> = {}, extra: Partial<Entry> = {}): Entry {
  return {
    task: {
      repo: "acme/shop",
      ticket: "SHOP-1",
      title: "Fix the cart total",
      summary: "The cart total ignored shipping discounts; now it applies them.",
      ...overrides,
    },
    sources: [
      {
        repo: "acme/shop",
        kind: "pr",
        ref: "10",
        merged_at: "2026-11-02T10:00:00Z",
        url: "https://github.com/acme/shop/pull/10",
      },
    ],
    technologies: [
      { name: "Salesforce Commerce Cloud", kind: "platform" },
      { name: "Node.js", kind: "platform" },
    ],
    learnings: [
      {
        title: "Shipping discounts apply after tax",
        body: "The order calculate hook applies shipping promotions after taxes, so totals must be read after calculate.",
        technologies: ["Salesforce Commerce Cloud"],
        keywords: ["calculate hook"],
      },
    ],
    ...extra,
  };
}

/** Rows in a table, optionally filtered. */
export const rows = (conn: Conn, table: SQLiteTable, where?: SQL) =>
  conn.select({ n: count() }).from(table).where(where).get()?.n ?? 0;

/** Invented tailnet: the owner's laptop, a friend's phone, a tagged CI runner and a node without a user. */
const people: Record<string, Identity> = {
  "100.64.0.1": { login: "owner@example.com", name: "Owner", node: "laptop", tags: [] },
  "100.64.0.2": { login: "friend@example.com", name: "Friend", node: "phone", tags: [] },
  "100.64.0.3": { login: "tagged-devices", name: "", node: "ci-runner", tags: ["tag:ci"] },
  "100.64.0.4": { login: "", name: "", node: "", tags: [] },
};

/** `tailscale whois` over the invented tailnet; unknown addresses fail like the real one. */
export const whois = (ip: string): Identity => {
  const who = people[ip];
  if (!who) throw new Error("no such peer");
  return who;
};
