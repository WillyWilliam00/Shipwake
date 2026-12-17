// Technologies: alias normalization, resolution against the database and the bundled seed, review, merge, and
// "not a technology" (ignored names).
import { readFileSync } from "node:fs";
import { KINDS, kindSchema, type IgnoredTech, type Kind, type TechSummary } from "@shipwake/shared";
import { and, eq, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { parse } from "smol-toml";
import { z } from "zod";
import type { Conn } from "../db/client.ts";
import { ignoredTechs, learnings, learningTech, tasks, taskTech, techAliases, technologies } from "../db/schema.ts";
import { SEED_ALIASES } from "../system/paths.ts";
import { invalid, notFound } from "./errors.ts";

export { KINDS };

/** Alias key: lowercase, every non-alphanumeric removed ("Node.js" -> "nodejs"). `#`/`+` are spelled out so C, C# and C++ differ. */
export function normalize(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replaceAll("#", "sharp")
    .replaceAll("+", "plus")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

const seedTechSchema = z.object({
  name: z.string(),
  kind: kindSchema.optional(),
  parent: z.string().optional(),
  aliases: z.array(z.string()).optional(),
});
type SeedTech = z.infer<typeof seedTechSchema>;

let seedIndex: Map<string, SeedTech> | undefined;

/** Bundled generic aliases (seed/aliases.toml), indexed by normalized alias. */
function seed(): Map<string, SeedTech> {
  if (!seedIndex) {
    const data = z.object({ tech: z.array(seedTechSchema) }).parse(parse(readFileSync(SEED_ALIASES, "utf8")));
    seedIndex = new Map();
    for (const tech of data.tech) {
      for (const name of [tech.name, ...(tech.aliases ?? [])]) seedIndex.set(normalize(name), tech);
    }
  }
  return seedIndex;
}

export interface TechRow {
  id: number;
  name: string;
  kind: Kind;
  isNew: boolean;
  parentId: number | null;
}

/** The technology one of whose names is `name` (any spelling), if any. */
export function lookup(conn: Conn, name: string): TechRow | undefined {
  return conn
    .select({
      id: technologies.id,
      name: technologies.name,
      kind: technologies.kind,
      isNew: technologies.isNew,
      parentId: technologies.parentId,
    })
    .from(techAliases)
    .innerJoin(technologies, eq(technologies.id, techAliases.techId))
    .where(eq(techAliases.aliasNorm, normalize(name)))
    .get();
}

/** Like lookup, but an unknown name is an error. */
export function requireTech(conn: Conn, name: string): TechRow {
  const row = lookup(conn, name);
  if (!row) throw notFound(`unknown technology: ${name}`);
  return row;
}

function techById(conn: Conn, id: number): TechRow {
  const row = conn
    .select({
      id: technologies.id,
      name: technologies.name,
      kind: technologies.kind,
      isNew: technologies.isNew,
      parentId: technologies.parentId,
    })
    .from(technologies)
    .where(eq(technologies.id, id))
    .get();
  if (!row) throw notFound(`technology ${id} not found`);
  return row;
}

function addAlias(conn: Conn, name: string, techId: number): void {
  const norm = normalize(name);
  if (norm) conn.insert(techAliases).values({ aliasNorm: norm, alias: name, techId }).onConflictDoNothing().run();
}

function create(conn: Conn, name: string, kind: Kind, parentId: number | null, isNew: boolean): number {
  const row = conn
    .insert(technologies)
    .values({ name, kind, parentId, isNew })
    .returning({ id: technologies.id })
    .get();
  addAlias(conn, name, row.id);
  return row.id;
}

const checkKind = (kind: string, name?: string): Kind => {
  const parsed = kindSchema.safeParse(kind);
  if (!parsed.success) {
    throw invalid(`invalid kind ${JSON.stringify(kind)}${name ? ` for ${name}` : ""}; use one of ${KINDS.join(", ")}`);
  }
  return parsed.data;
};

/**
 * Id of the canonical technology for `name`, creating it if unknown. Order: an alias already in the database,
 * then the bundled seed (created as known, not new), otherwise a new technology for the owner to review.
 */
export function resolve(conn: Conn, rawName: string, kind?: string | null, parent?: string | null): number {
  const name = rawName.trim();
  if (!normalize(name)) throw invalid(`invalid technology name: ${JSON.stringify(name)}`);
  if (isIgnored(conn, name)) {
    throw invalid(
      `${name} is not a technology for the owner (ignored); shipwake tech unignore ${JSON.stringify(name)} to use it again`,
    );
  }
  const row = lookup(conn, name);
  if (row) return row.id;
  const seeded = seed().get(normalize(name));
  if (seeded) {
    const canonical = lookup(conn, seeded.name);
    if (canonical) {
      // the canonical name exists (e.g. after a merge): just learn the alias
      addAlias(conn, name, canonical.id);
      return canonical.id;
    }
    const parentId = seeded.parent ? resolve(conn, seeded.parent) : null;
    const id = create(conn, seeded.name, seeded.kind ?? "tool", parentId, false);
    for (const a of [...(seeded.aliases ?? []), name]) addAlias(conn, a, id);
    return id;
  }
  const checked = kind ? checkKind(kind, name) : "tool";
  const parentId = parent ? resolve(conn, parent) : null;
  return create(conn, name, checked, parentId, true);
}

/** Ids of every technology, to report the ones an operation created (`newTechsSince`). */
export const techIds = (conn: Conn) =>
  new Set(
    conn
      .select({ id: technologies.id })
      .from(technologies)
      .all()
      .map((r) => r.id),
  );

/** Names of new (unreviewed) technologies created since `before` was taken. */
export function newTechsSince(conn: Conn, before: Set<number>): string[] {
  return conn
    .select({ id: technologies.id, name: technologies.name })
    .from(technologies)
    .where(eq(technologies.isNew, true))
    .all()
    .filter((r) => !before.has(r.id))
    .map((r) => r.name);
}

const namesOf = <T extends { name: string }>(rows: T[]) => rows.map((r) => r.name).join(", ");

/** Rewrite tasks.techs / learnings.techs (indexed by full-text search) from the link tables. */
export function refreshDenormalized(conn: Conn, taskIds: number[] = [], learningIds: number[] = []): void {
  for (const id of new Set(taskIds)) {
    const names = conn
      .select({ name: technologies.name })
      .from(taskTech)
      .innerJoin(technologies, eq(technologies.id, taskTech.techId))
      .where(eq(taskTech.taskId, id))
      .orderBy(technologies.name)
      .all();
    const text = namesOf(names);
    conn
      .update(tasks)
      .set({ techs: text })
      .where(and(eq(tasks.id, id), ne(tasks.techs, text)))
      .run();
  }
  for (const id of new Set(learningIds)) {
    const names = conn
      .select({ name: technologies.name })
      .from(learningTech)
      .innerJoin(technologies, eq(technologies.id, learningTech.techId))
      .where(eq(learningTech.learningId, id))
      .orderBy(technologies.name)
      .all();
    const text = namesOf(names);
    conn
      .update(learnings)
      .set({ techs: text })
      .where(and(eq(learnings.id, id), ne(learnings.techs, text)))
      .run();
  }
}

const linkedTasks = (conn: Conn, techId: number) =>
  conn
    .select({ id: taskTech.taskId })
    .from(taskTech)
    .where(eq(taskTech.techId, techId))
    .all()
    .map((r) => r.id);

const linkedLearnings = (conn: Conn, techId: number) =>
  conn
    .select({ id: learningTech.learningId })
    .from(learningTech)
    .where(eq(learningTech.techId, techId))
    .all()
    .map((r) => r.id);

/** Merge technology `from` into `into`: links move, every name of `from` becomes an alias of `into`. */
export function merge(conn: Conn, from: string | number, into: string | number) {
  return conn.transaction((tx) => {
    const src = typeof from === "number" ? techById(tx, from) : requireTech(tx, from);
    const dst = typeof into === "number" ? techById(tx, into) : requireTech(tx, into);
    if (src.id === dst.id) throw invalid(`${from} and ${into} are already the same technology (${dst.name})`);
    const taskIds = linkedTasks(tx, src.id);
    const learningIds = linkedLearnings(tx, src.id);
    for (const taskId of taskIds) tx.insert(taskTech).values({ taskId, techId: dst.id }).onConflictDoNothing().run();
    for (const learningId of learningIds) {
      tx.insert(learningTech).values({ learningId, techId: dst.id }).onConflictDoNothing().run();
    }
    tx.update(techAliases).set({ techId: dst.id }).where(eq(techAliases.techId, src.id)).run();
    tx.update(technologies)
      .set({ parentId: dst.id })
      .where(and(eq(technologies.parentId, src.id), ne(technologies.id, dst.id)))
      .run();
    tx.update(technologies)
      .set({ parentId: null })
      .where(and(eq(technologies.id, dst.id), eq(technologies.parentId, src.id)))
      .run();
    tx.delete(technologies).where(eq(technologies.id, src.id)).run(); // cascades the old links
    tx.update(technologies).set({ isNew: false }).where(eq(technologies.id, dst.id)).run();
    refreshDenormalized(tx, taskIds, learningIds);
    return { merged: src.name, into: dst.name, tasks: taskIds.length, learnings: learningIds.length };
  });
}

/** Every technology with its use counts and other names, most used first; `onlyNew`: those to review. */
export function listTechs(conn: Conn, { onlyNew = false } = {}): TechSummary[] {
  const parent = alias(technologies, "parent");
  const taskCount =
    sql<number>`(SELECT count(*) FROM ${taskTech} WHERE ${taskTech.techId} = ${technologies.id})`.mapWith(Number);
  const learningCount =
    sql<number>`(SELECT count(*) FROM ${learningTech} WHERE ${learningTech.techId} = ${technologies.id})`.mapWith(
      Number,
    );
  const rows = conn
    .select({
      id: technologies.id,
      name: technologies.name,
      kind: technologies.kind,
      is_new: technologies.isNew,
      parent: parent.name,
      tasks: taskCount,
      learnings: learningCount,
      aliases: sql<
        string | null
      >`(SELECT group_concat(${techAliases.alias}, char(31)) FROM ${techAliases} WHERE ${techAliases.techId} = ${technologies.id})`,
    })
    .from(technologies)
    .leftJoin(parent, eq(parent.id, technologies.parentId))
    .where(onlyNew ? eq(technologies.isNew, true) : undefined)
    .orderBy(sql`${taskCount} + ${learningCount} DESC`, technologies.name)
    .all();
  return rows.map((r) => ({
    ...r,
    aliases: (r.aliases ?? "")
      .split("\x1f")
      .filter((a) => a && normalize(a) !== normalize(r.name))
      .sort((a, b) => a.localeCompare(b)),
  }));
}

/** Keep a technology (no longer new), optionally changing its kind. */
export function markReviewed(conn: Conn, name: string | number, kind?: string | null) {
  return conn.transaction((tx) => {
    const row = typeof name === "number" ? techById(tx, name) : requireTech(tx, name);
    const set: { isNew: false; kind?: Kind } = { isNew: false };
    if (kind) set.kind = checkKind(kind);
    tx.update(technologies).set(set).where(eq(technologies.id, row.id)).run();
    return { reviewed: row.name };
  });
}

/** All names (canonical first, then aliases) of the technology matching `name`, or []. */
export function expansions(conn: Conn, name: string): string[] {
  const row = lookup(conn, name);
  if (!row) return [];
  const aliases = conn
    .select({ alias: techAliases.alias })
    .from(techAliases)
    .where(eq(techAliases.techId, row.id))
    .all()
    .map((r) => r.alias);
  const seen = new Set<string>();
  return [row.name, ...aliases].filter((n) => !seen.has(n.toLowerCase()) && !!seen.add(n.toLowerCase()));
}

/** Delete a technology that no task or learning uses any more (`shipwake tech review` lists them). */
export function deleteTech(conn: Conn, name: string | number): { deleted: string; aliases: number } {
  return conn.transaction((tx) => {
    const row = typeof name === "number" ? techById(tx, name) : requireTech(tx, name);
    const taskCount = linkedTasks(tx, row.id).length;
    const learningCount = linkedLearnings(tx, row.id).length;
    if (taskCount || learningCount) {
      throw invalid(
        `${row.name} is still linked to ${taskCount} task(s) and ${learningCount} learning(s); remove it with shipwake task edit --remove-tech or shipwake learning edit --remove-tech, merge it with shipwake tech merge, or drop it everywhere with shipwake tech ignore`,
      );
    }
    const aliasCount = countAliases(tx, row.id);
    tx.update(technologies).set({ parentId: null }).where(eq(technologies.parentId, row.id)).run();
    tx.delete(technologies).where(eq(technologies.id, row.id)).run(); // aliases cascade
    return { deleted: row.name, aliases: aliasCount };
  });
}

const countAliases = (conn: Conn, techId: number) =>
  conn.select({ alias: techAliases.alias }).from(techAliases).where(eq(techAliases.techId, techId)).all().length;

// ---------------------------------------------------------------- not a technology

/** True when the owner marked this name as not a technology (`shipwake tech ignore`). */
export function isIgnored(conn: Conn, name: string): boolean {
  return !!conn
    .select({ name: ignoredTechs.name })
    .from(ignoredTechs)
    .where(eq(ignoredTechs.nameNorm, normalize(name)))
    .get();
}

/**
 * "Not a technology": unlink the technology from every task and learning, delete it, and remember its names
 * (canonical and aliases) so `shipwake add` drops them from then on. A name Shipwake does not know yet is only
 * remembered. Children of the technology lose their parent.
 */
export function ignoreTech(conn: Conn, rawName: string) {
  const name = rawName.trim();
  if (!normalize(name)) throw invalid(`invalid technology name: ${JSON.stringify(name)}`);
  return conn.transaction((tx) => {
    const row = lookup(tx, name);
    const canonical = row?.name ?? name;
    let names = [canonical];
    let taskIds: number[] = [];
    let learningIds: number[] = [];
    if (row) {
      names = expansions(tx, canonical);
      taskIds = linkedTasks(tx, row.id);
      learningIds = linkedLearnings(tx, row.id);
      tx.update(technologies).set({ parentId: null }).where(eq(technologies.parentId, row.id)).run();
      tx.delete(technologies).where(eq(technologies.id, row.id)).run(); // links and aliases cascade
      refreshDenormalized(tx, taskIds, learningIds);
    }
    for (const n of names) {
      tx.insert(ignoredTechs)
        .values({ nameNorm: normalize(n), name: n, tech: canonical })
        .onConflictDoUpdate({ target: ignoredTechs.nameNorm, set: { tech: canonical } })
        .run();
    }
    return { ignored: canonical, names, tasks: taskIds.length, learnings: learningIds.length };
  });
}

/** Undo `ignoreTech` for the group `name` belongs to. The technology itself comes back when an entry names it again. */
export function unignoreTech(conn: Conn, name: string): { unignored: string; names: string[] } {
  return conn.transaction((tx) => {
    const row = tx
      .select({ tech: ignoredTechs.tech })
      .from(ignoredTechs)
      .where(eq(ignoredTechs.nameNorm, normalize(name)))
      .get();
    if (!row) throw notFound(`${name} is not ignored`);
    const names = tx
      .select({ name: ignoredTechs.name })
      .from(ignoredTechs)
      .where(eq(ignoredTechs.tech, row.tech))
      .orderBy(sql`${ignoredTechs.name} COLLATE NOCASE`)
      .all()
      .map((r) => r.name);
    tx.delete(ignoredTechs).where(eq(ignoredTechs.tech, row.tech)).run();
    return { unignored: row.tech, names };
  });
}

export function listIgnored(conn: Conn): IgnoredTech[] {
  const groups = new Map<string, IgnoredTech>();
  const rows = conn
    .select({ name: ignoredTechs.name, tech: ignoredTechs.tech, ignoredAt: ignoredTechs.ignoredAt })
    .from(ignoredTechs)
    .orderBy(sql`${ignoredTechs.ignoredAt} DESC`, sql`${ignoredTechs.name} COLLATE NOCASE`)
    .all();
  for (const r of rows) {
    const g = groups.get(r.tech) ?? { name: r.tech, aliases: [], ignored_at: r.ignoredAt };
    if (normalize(r.name) !== normalize(r.tech)) g.aliases.push(r.name);
    groups.set(r.tech, g);
  }
  return [...groups.values()];
}
