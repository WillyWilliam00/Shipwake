// Technologies: alias normalization, resolution against the DB and the bundled seed, merge.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { all, get, run, type DB, type Row } from "./db.ts";
import { parseToml } from "./toml.ts";

export const KINDS = ["language", "framework", "platform", "service", "tool", "library"] as const;
export type Kind = (typeof KINDS)[number];

export class TechError extends Error {}

/** Alias key: lowercase, every non-alphanumeric removed ("Node.js" -> "nodejs"). `#`/`+` are spelled out so C, C# and C++ differ. */
export function normalize(name: string): string {
  return name.trim().toLowerCase().replaceAll("#", "sharp").replaceAll("+", "plus").replace(/[^\p{L}\p{N}]+/gu, "");
}

interface SeedTech { name: string; kind?: Kind; parent?: string; aliases?: string[] }
let seedIndex: Map<string, SeedTech> | undefined;

/** Bundled generic aliases (seed/aliases.toml), indexed by normalized alias. */
export function seed(): Map<string, SeedTech> {
  if (!seedIndex) {
    const data = parseToml(readFileSync(join(import.meta.dirname, "..", "seed", "aliases.toml"), "utf8"));
    seedIndex = new Map();
    for (const tech of (data.tech ?? []) as unknown as SeedTech[]) {
      for (const alias of [tech.name, ...(tech.aliases ?? [])]) seedIndex.set(normalize(alias), tech);
    }
  }
  return seedIndex;
}

export function lookup(db: DB, name: string): Row | undefined {
  return get(db, "SELECT t.* FROM tech_aliases a JOIN technologies t ON t.id = a.tech_id WHERE a.alias_norm = ?", [normalize(name)]);
}

export function addAlias(db: DB, alias: string, techId: number): void {
  const norm = normalize(alias);
  if (norm) run(db, "INSERT INTO tech_aliases(alias_norm, alias, tech_id) VALUES (?, ?, ?) ON CONFLICT(alias_norm) DO NOTHING", [norm, alias, techId]);
}

function create(db: DB, name: string, kind: string, parentId: number | null, isNew: boolean): number {
  const id = Number(run(db, "INSERT INTO technologies(name, kind, parent_id, is_new) VALUES (?, ?, ?, ?)", [name, kind, parentId, isNew ? 1 : 0]).lastInsertRowid);
  addAlias(db, name, id);
  return id;
}

/**
 * Id of the canonical technology for `name`, creating it if unknown. Order: an alias already in the
 * DB, then the bundled seed (created as known, is_new=0), otherwise a new technology (is_new=1) to review.
 */
export function resolve(db: DB, name: string, kind?: string | null, parent?: string | null): number {
  name = name.trim();
  if (!normalize(name)) throw new TechError(`invalid technology name: ${JSON.stringify(name)}`);
  const row = lookup(db, name);
  if (row) return row.id;
  const seeded = seed().get(normalize(name));
  if (seeded) {
    const canonical = lookup(db, seeded.name);
    if (canonical) { // the canonical name exists (e.g. after a merge): just learn the alias
      addAlias(db, name, canonical.id);
      return canonical.id;
    }
    const parentId = seeded.parent ? resolve(db, seeded.parent) : null;
    const id = create(db, seeded.name, seeded.kind ?? "tool", parentId, false);
    for (const alias of [...(seeded.aliases ?? []), name]) addAlias(db, alias, id);
    return id;
  }
  if (kind && !KINDS.includes(kind as Kind)) throw new TechError(`invalid kind ${JSON.stringify(kind)} for ${name}; use one of ${KINDS.join(", ")}`);
  const parentId = parent ? resolve(db, parent) : null;
  return create(db, name, kind || "tool", parentId, true);
}

/** Rewrite tasks.techs / learnings.techs (indexed by full-text search) from the link tables. */
export function refreshDenormalized(db: DB, taskIds: number[] = [], learningIds: number[] = []): void {
  const pairs: [string, string, string, number[]][] = [["tasks", "task_tech", "task_id", taskIds], ["learnings", "learning_tech", "learning_id", learningIds]];
  for (const [table, link, col, ids] of pairs) {
    for (const id of ids) {
      const names = all(db, `SELECT t.name FROM ${link} l JOIN technologies t ON t.id = l.tech_id WHERE l.${col} = ? ORDER BY t.name COLLATE NOCASE`, [id]).map((r) => r.name);
      const text = names.join(", ");
      run(db, `UPDATE ${table} SET techs = ? WHERE id = ? AND techs IS NOT ?`, [text, id, text]);
    }
  }
}

/** Merge technology `from` into `into`: links move, every name of `from` becomes an alias of `into`. */
export function merge(db: DB, from: string, into: string) {
  const src = lookup(db, from);
  const dst = lookup(db, into);
  if (!src) throw new TechError(`unknown technology: ${from}`);
  if (!dst) throw new TechError(`unknown technology: ${into}`);
  if (src.id === dst.id) throw new TechError(`${from} and ${into} are already the same technology (${dst.name})`);
  const [s, d] = [src.id, dst.id];
  const tasks = all(db, "SELECT task_id FROM task_tech WHERE tech_id = ?", [s]).map((r) => r.task_id);
  const learnings = all(db, "SELECT learning_id FROM learning_tech WHERE tech_id = ?", [s]).map((r) => r.learning_id);
  run(db, "INSERT OR IGNORE INTO task_tech(task_id, tech_id) SELECT task_id, ? FROM task_tech WHERE tech_id = ?", [d, s]);
  run(db, "INSERT OR IGNORE INTO learning_tech(learning_id, tech_id) SELECT learning_id, ? FROM learning_tech WHERE tech_id = ?", [d, s]);
  run(db, "UPDATE tech_aliases SET tech_id = ? WHERE tech_id = ?", [d, s]);
  run(db, "UPDATE technologies SET parent_id = ? WHERE parent_id = ? AND id != ?", [d, s, d]);
  run(db, "UPDATE technologies SET parent_id = NULL WHERE id = ? AND parent_id = ?", [d, s]);
  run(db, "DELETE FROM technologies WHERE id = ?", [s]); // cascades the old links
  run(db, "UPDATE technologies SET is_new = 0 WHERE id = ?", [d]);
  refreshDenormalized(db, tasks, learnings);
  return { merged: src.name as string, into: dst.name as string, tasks: tasks.length, learnings: learnings.length };
}

export interface TechSummary { id: number; name: string; kind: string; is_new: boolean; parent: string | null; tasks: number; learnings: number; aliases: string[] }

export function listTechs(db: DB, onlyNew = false): TechSummary[] {
  return all(db, `
    SELECT t.id, t.name, t.kind, t.is_new, p.name AS parent,
           (SELECT count(*) FROM task_tech WHERE tech_id = t.id) AS tasks,
           (SELECT count(*) FROM learning_tech WHERE tech_id = t.id) AS learnings,
           (SELECT group_concat(alias, char(31)) FROM tech_aliases WHERE tech_id = t.id) AS aliases
    FROM technologies t LEFT JOIN technologies p ON p.id = t.parent_id
    ${onlyNew ? "WHERE t.is_new = 1" : ""}
    ORDER BY tasks + learnings DESC, t.name COLLATE NOCASE`).map((r) => ({
    ...r,
    is_new: Boolean(r.is_new),
    aliases: String(r.aliases ?? "").split("\x1f").filter((a) => a && normalize(a) !== normalize(r.name)),
  })) as TechSummary[];
}

export function markReviewed(db: DB, name: string, kind?: string | null) {
  const row = lookup(db, name);
  if (!row) throw new TechError(`unknown technology: ${name}`);
  if (kind) {
    if (!KINDS.includes(kind as Kind)) throw new TechError(`invalid kind ${JSON.stringify(kind)}; use one of ${KINDS.join(", ")}`);
    run(db, "UPDATE technologies SET kind = ? WHERE id = ?", [kind, row.id]);
  }
  run(db, "UPDATE technologies SET is_new = 0 WHERE id = ?", [row.id]);
  return { reviewed: row.name as string };
}

/** All names (canonical first, then aliases) of the technology matching `name`, or []. */
export function expansions(db: DB, name: string): string[] {
  const row = lookup(db, name);
  if (!row) return [];
  const names = [row.name, ...all(db, "SELECT alias FROM tech_aliases WHERE tech_id = ?", [row.id]).map((r) => r.alias)];
  const seen = new Set<string>();
  return names.filter((n) => !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()));
}
