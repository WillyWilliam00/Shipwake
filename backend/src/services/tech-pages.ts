// A technology's page and "Where from?": the records that brought it in.
import type { TechDetail, TechOrigins } from "@shipwake/shared";
import { and, desc, eq, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Conn } from "../db/client.ts";
import { learnings, learningTech, tasks, taskTech, techAliases, technologies } from "../db/schema.ts";
import { notFound } from "./errors.ts";
import { learningsWhere, sourceLabel, sourceRows, sourceUrl } from "./tasks.ts";

const tasksOf = (conn: Conn, techId: number) =>
  conn.select({ id: taskTech.taskId }).from(taskTech).where(eq(taskTech.techId, techId));
const learningsOf = (conn: Conn, techId: number) =>
  conn.select({ id: learningTech.learningId }).from(learningTech).where(eq(learningTech.techId, techId));

/** A technology with its names, children, tasks and learnings, optionally of one year only. */
export function techDetail(conn: Conn, id: number, year?: number): TechDetail {
  const parent = alias(technologies, "parent");
  const row = conn
    .select({
      id: technologies.id,
      name: technologies.name,
      kind: technologies.kind,
      is_new: technologies.isNew,
      parent_id: technologies.parentId,
      parent: parent.name,
      created_at: technologies.createdAt,
    })
    .from(technologies)
    .leftJoin(parent, eq(parent.id, technologies.parentId))
    .where(eq(technologies.id, id))
    .get();
  if (!row) throw notFound(`technology ${id} not found`);
  const inYear = (column: typeof tasks.lastAt | typeof learnings.learnedAt) =>
    year ? sql`substr(coalesce(${column}, ''), 1, 4) = ${String(year)}` : undefined;
  return {
    ...row,
    aliases: conn
      .select({ alias: techAliases.alias })
      .from(techAliases)
      .where(and(eq(techAliases.techId, id), ne(techAliases.alias, row.name)))
      .orderBy(sql`${techAliases.alias} COLLATE NOCASE`)
      .all()
      .map((r) => r.alias),
    children: conn
      .select({ id: technologies.id, name: technologies.name })
      .from(technologies)
      .where(eq(technologies.parentId, id))
      .orderBy(technologies.name)
      .all(),
    // over every year, whatever `year` filters below (the "Not a technology" confirmation says how many lose it)
    counts: { tasks: tasksOf(conn, id).all().length, learnings: learningsOf(conn, id).all().length },
    learnings: learningsWhere(conn, and(inArray(learnings.id, learningsOf(conn, id)), inYear(learnings.learnedAt))),
    tasks: conn
      .select({
        id: tasks.id,
        repo: tasks.repo,
        ticket: tasks.ticket,
        title: tasks.title,
        summary: tasks.summary,
        last_at: tasks.lastAt,
      })
      .from(tasks)
      .where(and(inArray(tasks.id, tasksOf(conn, id)), inYear(tasks.lastAt)))
      .orderBy(desc(tasks.lastAt))
      .all(),
    years: conn
      .selectDistinct({ y: sql<string>`substr(${tasks.lastAt}, 1, 4)` })
      .from(tasks)
      .innerJoin(taskTech, eq(taskTech.taskId, tasks.id))
      .where(and(eq(taskTech.techId, id), isNotNull(tasks.lastAt)))
      .orderBy(desc(sql`1`))
      .all()
      .map((r) => Number(r.y)),
    year: year ?? null,
  };
}

const originSources = (conn: Conn, taskId: number) =>
  sourceRows(conn, taskId).map((s) => ({
    id: s.id,
    kind: s.kind,
    repo: s.repo,
    ref: s.ref,
    url: sourceUrl(s),
    title: s.title,
    merged_at: s.merged_at,
    label: sourceLabel(s),
  }));

/**
 * "Where from?": the records that brought a technology in. Its tasks (newest first) and learnings, each with the
 * PRs and commits behind it; a learning's sources are those of its task.
 */
export function techOrigins(conn: Conn, id: number): TechOrigins {
  const row = conn
    .select({ id: technologies.id, name: technologies.name, kind: technologies.kind, is_new: technologies.isNew })
    .from(technologies)
    .where(eq(technologies.id, id))
    .get();
  if (!row) throw notFound(`technology ${id} not found`);
  const date = sql<string>`coalesce(${tasks.lastAt}, ${tasks.createdAt})`;
  return {
    ...row,
    tasks: conn
      .select({ id: tasks.id, repo: tasks.repo, ticket: tasks.ticket, title: tasks.title, date })
      .from(taskTech)
      .innerJoin(tasks, eq(tasks.id, taskTech.taskId))
      .where(eq(taskTech.techId, id))
      .orderBy(desc(date), desc(tasks.id))
      .all()
      .map((t) => ({ ...t, sources: originSources(conn, t.id) })),
    learnings: conn
      .select({
        id: learnings.id,
        title: learnings.title,
        task_id: learnings.taskId,
        date: learnings.learnedAt,
        task_title: tasks.title,
        repo: tasks.repo,
        ticket: tasks.ticket,
      })
      .from(learningTech)
      .innerJoin(learnings, eq(learnings.id, learningTech.learningId))
      .leftJoin(tasks, eq(tasks.id, learnings.taskId))
      .where(eq(learningTech.techId, id))
      .orderBy(desc(learnings.learnedAt), desc(learnings.id))
      .all()
      .map((l) => ({ ...l, sources: l.task_id ? originSources(conn, l.task_id) : [] })),
  };
}
