// Read-only views of recorded work shared by the CLI and the API: a task, the recent weeks, counts.
import type { Learning, Recent, Stats, TaskDetail, TaskRef, TaskSource, TechRef } from "@shipwake/shared";
import { and, count, countDistinct, desc, eq, gte, lt, ne, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Conn } from "../db/client.ts";
import { learnings, learningTech, repos, sources, tasks, taskSources, taskTech, technologies } from "../db/schema.ts";
import { splitKeywords } from "./entries.ts";
import { notFound } from "./errors.ts";

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");

const taskRef = { id: tasks.id, repo: tasks.repo, ticket: tasks.ticket, title: tasks.title };
const techRef = { id: technologies.id, name: technologies.name, kind: technologies.kind };

export const taskTechs = (conn: Conn, taskId: number): TechRef[] =>
  conn
    .select(techRef)
    .from(taskTech)
    .innerJoin(technologies, eq(technologies.id, taskTech.techId))
    .where(eq(taskTech.taskId, taskId))
    .orderBy(technologies.name)
    .all();

const learningTechs = (conn: Conn, learningId: number): TechRef[] =>
  conn
    .select(techRef)
    .from(learningTech)
    .innerJoin(technologies, eq(technologies.id, learningTech.techId))
    .where(eq(learningTech.learningId, learningId))
    .orderBy(technologies.name)
    .all();

/** Tasks a source belongs to, except `exceptTask`. */
const sourceTasks = (conn: Conn, sourceId: number, exceptTask = 0): TaskRef[] =>
  conn
    .select(taskRef)
    .from(taskSources)
    .innerJoin(tasks, eq(tasks.id, taskSources.taskId))
    .where(and(eq(taskSources.sourceId, sourceId), ne(tasks.id, exceptTask)))
    .orderBy(tasks.ticket, tasks.id)
    .all();

/** PRs and commits linked to a task, oldest first. */
export const sourceRows = (conn: Conn, taskId: number) =>
  conn
    .select({
      id: sources.id,
      kind: sources.kind,
      repo: sources.repo,
      ref: sources.ref,
      branch: sources.branch,
      url: sources.url,
      title: sources.title,
      merged_at: sources.mergedAt,
      additions: sources.additions,
      deletions: sources.deletions,
    })
    .from(taskSources)
    .innerJoin(sources, eq(sources.id, taskSources.sourceId))
    .where(eq(taskSources.taskId, taskId))
    .orderBy(sources.mergedAt, sources.id)
    .all();

/** Sources of a task, each with the other tasks it also belongs to (a PR closing several tickets). */
export const taskSourcesOf = (conn: Conn, taskId: number): TaskSource[] =>
  sourceRows(conn, taskId).map((s) => ({ ...s, tasks: sourceTasks(conn, s.id, taskId) }));

/** "acme/shop#12" for a PR, "acme/shop@1a2b3c4" for a commit. */
export const sourceLabel = (s: { kind: string; repo: string; ref: string }) =>
  s.kind === "pr" ? `${s.repo}#${s.ref}` : `${s.repo}@${s.ref.slice(0, 7)}`;

/** GitHub link of a source; recorded sources normally carry one. */
export const sourceUrl = (s: { kind: string; repo: string; ref: string; url?: string | null }) =>
  s.url || `https://github.com/${s.repo}/${s.kind === "pr" ? "pull" : "commit"}/${s.ref}`;

/** Tasks that share at least one source with `taskId`. */
function relatedTasks(conn: Conn, taskId: number): TaskRef[] {
  const other = alias(taskSources, "other");
  return conn
    .selectDistinct(taskRef)
    .from(taskSources)
    .innerJoin(other, and(eq(other.sourceId, taskSources.sourceId), ne(other.taskId, taskSources.taskId)))
    .innerJoin(tasks, eq(tasks.id, other.taskId))
    .where(eq(taskSources.taskId, taskId))
    .orderBy(tasks.ticket, tasks.id)
    .all();
}

/** Learnings matching `where`, newest first, with their task and technologies. */
export function learningsWhere(conn: Conn, where: SQL | undefined): Learning[] {
  return conn
    .select({
      id: learnings.id,
      task_id: learnings.taskId,
      title: learnings.title,
      body: learnings.body,
      keywords: learnings.keywords,
      learned_at: learnings.learnedAt,
      task_title: tasks.title,
      repo: tasks.repo,
      ticket: tasks.ticket,
    })
    .from(learnings)
    .leftJoin(tasks, eq(tasks.id, learnings.taskId))
    .where(where)
    .orderBy(desc(learnings.learnedAt))
    .all()
    .map((l) => ({ ...l, keywords: splitKeywords(l.keywords), technologies: learningTechs(conn, l.id) }));
}

/** One task with its technologies, sources, related tasks and learnings. */
export function taskDetail(conn: Conn, id: number): TaskDetail {
  const row = conn.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!row) throw notFound(`task ${id} not found`);
  return {
    id: row.id,
    repo: row.repo,
    key: row.key,
    ticket: row.ticket,
    title: row.title,
    summary: row.summary,
    problem: row.problem,
    solution: row.solution,
    keywords: splitKeywords(row.keywords),
    first_at: row.firstAt,
    last_at: row.lastAt,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    technologies: taskTechs(conn, id),
    sources: taskSourcesOf(conn, id),
    related: relatedTasks(conn, id),
    learnings: learningsWhere(conn, eq(learnings.taskId, id)),
  };
}

/** Tasks of the `weeks` weeks before `before`, grouped by ISO week (Monday) then repo, newest first. */
export function recent(
  conn: Conn,
  { weeks = 8, before }: { weeks?: number; before?: string | undefined } = {},
): Recent {
  const end = before ? new Date(before) : new Date(Date.now() + 86400_000);
  const start = new Date(end.valueOf() - weeks * 7 * 86400_000);
  const when = sql<string>`coalesce(${tasks.lastAt}, ${tasks.createdAt})`;
  const rows = conn
    .select({
      ...taskRef,
      summary: tasks.summary,
      first_at: tasks.firstAt,
      last_at: tasks.lastAt,
      learnings: sql<number>`(SELECT count(*) FROM ${learnings} WHERE ${learnings.taskId} = ${tasks.id})`.mapWith(
        Number,
      ),
    })
    .from(tasks)
    .where(and(gte(when, iso(start)), lt(when, iso(end))))
    .orderBy(desc(when))
    .all();
  type WeekTasks = Recent["weeks"][number]["repos"][number]["tasks"];
  const byWeek = new Map<string, Map<string, WeekTasks>>();
  for (const r of rows) {
    const date = new Date(r.last_at ?? end);
    const monday = new Date(
      Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - ((date.getUTCDay() + 6) % 7)),
    );
    const week = monday.toISOString().slice(0, 10);
    const reposOfWeek = byWeek.get(week) ?? new Map<string, WeekTasks>();
    byWeek.set(week, reposOfWeek);
    const list = reposOfWeek.get(r.repo) ?? [];
    reposOfWeek.set(r.repo, list);
    list.push({ ...r, technologies: taskTechs(conn, r.id) });
  }
  const older = conn
    .select({ d: sql<string | null>`max(${when})` })
    .from(tasks)
    .where(lt(when, iso(start)))
    .get();
  return {
    weeks: [...byWeek].map(([week, byRepo]) => ({
      week,
      repos: [...byRepo].map(([repo, list]) => ({ repo, tasks: list })),
    })),
    next_before: older?.d ? iso(start) : null,
  };
}

export function stats(conn: Conn): Stats {
  const n = (q: { n: number } | undefined) => q?.n ?? 0;
  return {
    tasks: n(conn.select({ n: count() }).from(tasks).get()),
    learnings: n(conn.select({ n: count() }).from(learnings).get()),
    technologies: n(conn.select({ n: count() }).from(technologies).get()),
    new_technologies: n(conn.select({ n: count() }).from(technologies).where(eq(technologies.isNew, true)).get()),
    repos: n(
      conn
        .select({ n: countDistinct(tasks.repo) })
        .from(tasks)
        .get(),
    ),
    pending: n(
      conn
        .select({ n: count() })
        .from(sources)
        .innerJoin(repos, eq(repos.name, sources.repo))
        .where(and(eq(sources.state, "pending"), eq(repos.state, "approved")))
        .get(),
    ),
  };
}
