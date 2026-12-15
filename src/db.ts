// SQLite (node:sqlite) connection and forward-only migrations.
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";

export type DB = DatabaseSync;
// Rows are plain objects whose shape is given by the SQL; typed loosely on purpose.
export type Row = any;
export type Params = Record<string, SQLInputValue> | SQLInputValue[];

const MIGRATIONS_DIR = join(import.meta.dirname, "migrations");

export const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

export function migrations(): { version: number; name: string; sql: string }[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .map((name) => ({ version: parseInt(name, 10), name, sql: readFileSync(join(MIGRATIONS_DIR, name), "utf8") }))
    .sort((a, b) => a.version - b.version);
}

export const schemaVersion = (db: DB) => Number(get(db, "PRAGMA user_version")!.user_version);

export function pendingMigrations(db: DB) {
  const current = schemaVersion(db);
  return migrations().filter((m) => m.version > current);
}

/** Apply pending migrations. An existing database is copied next to itself first (VACUUM INTO). */
export function migrate(db: DB, path?: string): { applied: string[]; backup?: string } {
  const todo = pendingMigrations(db);
  if (!todo.length) return { applied: [] };
  let backup: string | undefined;
  const current = schemaVersion(db);
  if (path && path !== ":memory:" && current > 0) {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
    backup = `${path}.bak-v${current}-${stamp}`;
    db.prepare("VACUUM INTO ?").run(backup);
  }
  const applied: string[] = [];
  for (const m of todo) {
    db.exec("BEGIN");
    try {
      db.exec(m.sql);
      db.exec(`PRAGMA user_version = ${m.version}`);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw new Error(`migration ${m.name} failed: ${(e as Error).message}`);
    }
    applied.push(m.name);
  }
  return { applied, backup };
}

export function connect(path: string, { migrateNow = true } = {}): DB {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  if (migrateNow) migrate(db, path);
  return db;
}

export const exists = (path: string) => existsSync(path);

export function all(db: DB, sql: string, params: Params = []): Row[] {
  const stmt = db.prepare(sql);
  return (Array.isArray(params) ? stmt.all(...params) : stmt.all(params)) as Row[];
}

export function get(db: DB, sql: string, params: Params = []): Row | undefined {
  const stmt = db.prepare(sql);
  return (Array.isArray(params) ? stmt.get(...params) : stmt.get(params)) as Row | undefined;
}

export function run(db: DB, sql: string, params: Params = []) {
  const stmt = db.prepare(sql);
  return Array.isArray(params) ? stmt.run(...params) : stmt.run(params);
}

/** Run `fn` inside BEGIN IMMEDIATE … COMMIT, rolling back on error. */
export function transaction<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
