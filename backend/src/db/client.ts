// The Shipwake database: one SQLite file through node:sqlite and Drizzle, migrated forward only.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { getMigrationsToRun } from "drizzle-orm/migrator.utils";
import { drizzle } from "drizzle-orm/node-sqlite";
import { migrate as runMigrations } from "drizzle-orm/node-sqlite/migrator";
import { MIGRATIONS_DIR } from "../system/paths.ts";

const MIGRATIONS = { migrationsFolder: MIGRATIONS_DIR };
const MIGRATIONS_TABLE = "__drizzle_migrations";

function wrap(client: DatabaseSync) {
  return drizzle({ client });
}

export type Db = ReturnType<typeof wrap>;
/** The database or a transaction on it: what services take, so that they compose inside one transaction. */
export type Conn = Pick<
  Db,
  "select" | "selectDistinct" | "insert" | "update" | "delete" | "all" | "get" | "run" | "transaction"
>;

export interface OpenOptions {
  /** Apply pending migrations (default), backing up an existing database first. */
  migrate?: boolean;
}

/** Opens the Shipwake database (a file path or ":memory:"): WAL, foreign keys, a 5 s busy timeout, migrated. */
export function openDb(path: string, { migrate = true }: OpenOptions = {}): Db {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const client = new DatabaseSync(path);
  client.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  const db = wrap(client);
  if (migrate) migrateDb(db, path);
  return db;
}

interface AppliedRow {
  id: number;
  hash: string;
  created_at: string;
  name: string | null;
}

function applied(db: Db): AppliedRow[] {
  const exists = db.get<{ found: number }>(
    sql`SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ${MIGRATIONS_TABLE}`,
  );
  if (!exists) return [];
  return db.all<AppliedRow>(sql`SELECT id, hash, created_at, name FROM ${sql.identifier(MIGRATIONS_TABLE)}`);
}

/** Names of the migrations this database has not run yet. */
export function pendingMigrations(db: Db): string[] {
  const local = readMigrationFiles(MIGRATIONS);
  return getMigrationsToRun({ localMigrations: local, dbMigrations: applied(db) }).map((m) => m.name);
}

/** How many migrations ran on this database; 0 for a new one. */
export const schemaVersion = (db: Db) => applied(db).length;

export interface MigrateResult {
  applied: string[];
  backup?: string;
}

/**
 * Apply pending migrations in one transaction. A database that already ran migrations is first copied next to
 * itself (`shipwake.db.bak-<n>-<time>`, VACUUM INTO), so a failed or unwanted upgrade can be undone by hand.
 */
export function migrateDb(db: Db, path?: string): MigrateResult {
  const todo = pendingMigrations(db);
  if (!todo.length) return { applied: [] };
  let backup: string | undefined;
  const version = schemaVersion(db);
  if (path && path !== ":memory:" && version > 0) {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "");
    backup = `${path}.bak-${version}-${stamp}`;
    db.run(sql`VACUUM INTO ${backup}`);
  }
  const failed = runMigrations(db, MIGRATIONS);
  if (failed) throw new Error(`migrations failed: ${failed.exitCode}`);
  return { applied: todo, ...(backup ? { backup } : {}) };
}

/** Close the database, checkpointing the WAL. */
export function closeDb(db: Db): void {
  if (db.$client.isOpen) db.$client.close();
}
