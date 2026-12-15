import { DatabaseSync } from "node:sqlite";
import { drizzle } from "drizzle-orm/node-sqlite";

/** Opens the devlog database (a file path or ":memory:") through Drizzle on node:sqlite. */
export function openDb(path: string) {
  const client = new DatabaseSync(path);
  client.exec("PRAGMA foreign_keys = ON");
  if (path !== ":memory:") client.exec("PRAGMA journal_mode = WAL");
  return drizzle({ client });
}

export type Db = ReturnType<typeof openDb>;
