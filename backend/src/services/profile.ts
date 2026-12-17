// "Your profile": what the recorded work says about its author over a period, and a technology over time.
// Work is dated by its sources: the day (UTC) a PR was merged or a commit was made. A task counts in a period when at
// least one of its PRs or commits falls in it, and a learning by its date. Sources without a date are left out.
import type { Period, PeriodQuery, Profile, ProfileTotals, TechProfile, TechUsage, Trend } from "@shipwake/shared";
import { and, count, countDistinct, desc, eq, inArray, isNotNull, ne, type SQL, sql } from "drizzle-orm";
import { alias, type SQLiteColumn } from "drizzle-orm/sqlite-core";
import type { Conn } from "../db/client.ts";
import { learnings, learningTech, sources, tasks, taskSources, taskTech, technologies } from "../db/schema.ts";
import { notFound } from "./errors.ts";

const DAY_MS = 86400_000;

/** YYYY-MM-DD of a date, in UTC. */
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** `day` moved by `n` days. */
export const addDays = (day: string, n: number) => isoDay(new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS));

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** Stored date-times from `lo` (null: from the beginning) to before `hi`. */
export interface Range {
  lo: string | null;
  hi: string;
}

/** The days `from` to `to`, both included, as bounds on stored date-times. */
export const range = (from: string | null, to: string): Range => ({
  lo: from ? `${from}T00:00:00Z` : null,
  hi: `${addDays(to, 1)}T00:00:00Z`,
});

/** Stored dates are ISO 8601 in UTC, so they compare as text (and the index on sources.merged_at serves). */
const inRange = (column: SQLiteColumn | SQL, r: Range) =>
  and(r.lo ? sql`${column} >= ${r.lo}` : sql`${column} IS NOT NULL`, sql`${column} < ${r.hi}`);

/** Filters on the work: one repository (the task's), one technology (tagged on the task). */
export interface WorkFilter {
  repo?: string | undefined;
  tech?: number | undefined;
}

/** Ids of the tasks tagged with a technology. */
const tasksOfTech = (conn: Conn, techId: number) =>
  conn.select({ id: taskTech.taskId }).from(taskTech).where(eq(taskTech.techId, techId));

/**
 * One row per PR or commit of a task, dated in `r` and filtered: what every count here starts from. A source shared
 * by two tasks (a PR closing two tickets) gives a row per task, so sources are counted with DISTINCT.
 */
export const workRows = (conn: Conn, r: Range, f: WorkFilter = {}) =>
  conn
    .select({
      taskId: taskSources.taskId,
      sourceId: sources.id,
      kind: sources.kind,
      sourceRepo: sql<string>`${sources.repo}`.as("source_repo"),
      ref: sources.ref,
      url: sources.url,
      title: sources.title,
      mergedAt: sql<string>`${sources.mergedAt}`.as("merged_at"),
      repo: tasks.repo,
      ticket: tasks.ticket,
      taskTitle: sql<string>`${tasks.title}`.as("task_title"),
      day: sql<string>`date(${sources.mergedAt})`.as("day"),
      month: sql<string>`strftime('%Y-%m', ${sources.mergedAt})`.as("month"),
    })
    .from(taskSources)
    .innerJoin(sources, eq(sources.id, taskSources.sourceId))
    .innerJoin(tasks, eq(tasks.id, taskSources.taskId))
    .where(
      and(
        inRange(sources.mergedAt, r),
        f.repo ? eq(tasks.repo, f.repo) : undefined,
        f.tech ? inArray(taskSources.taskId, tasksOfTech(conn, f.tech)) : undefined,
      ),
    )
    .as("work");

/** Ids of the tasks with work in `r`. */
const tasksIn = (conn: Conn, r: Range) => {
  const w = workRows(conn, r);
  return conn.selectDistinct({ id: w.taskId }).from(w);
};

/** The period asked for, with the previous one of the same length (none for all time). */
export function resolvePeriod(q: PeriodQuery, today = new Date()): Period {
  const to = q.to ?? isoDay(today);
  if (!q.from) return { from: null, to, previous: null };
  const prevTo = addDays(q.from, -1);
  return { from: q.from, to, previous: { from: addDays(prevTo, -daysBetween(q.from, to)), to: prevTo } };
}

const learnedAt = sql`coalesce(${learnings.learnedAt}, ${learnings.createdAt})`;

function totals(conn: Conn, r: Range): ProfileTotals {
  const w = workRows(conn, r);
  const distinctOf = (kind: "pr" | "commit") =>
    sql<number>`count(DISTINCT CASE WHEN ${w.kind} = ${kind} THEN ${w.sourceId} END)`.mapWith(Number);
  const row = conn
    .select({
      tasks: countDistinct(w.taskId),
      prs: distinctOf("pr"),
      commits: distinctOf("commit"),
      repos: countDistinct(w.repo),
      active_days: countDistinct(w.day),
    })
    .from(w)
    .get();
  const learned = conn.select({ n: count() }).from(learnings).where(inRange(learnedAt, r)).get();
  return {
    tasks: row?.tasks ?? 0,
    prs: row?.prs ?? 0,
    commits: row?.commits ?? 0,
    repos: row?.repos ?? 0,
    learnings: learned?.n ?? 0,
    active_days: row?.active_days ?? 0,
  };
}

/** Tasks per technology with work in `r`. */
function taskCountsByTech(conn: Conn, r: Range, techId?: number): Map<number, number> {
  const rows = conn
    .select({ tech: taskTech.techId, n: count() })
    .from(taskTech)
    .where(and(inArray(taskTech.taskId, tasksIn(conn, r)), techId ? eq(taskTech.techId, techId) : undefined))
    .groupBy(taskTech.techId)
    .all();
  return new Map(rows.map((x) => [x.tech, x.n]));
}

/** Learnings per technology dated in `r`. */
function learningCountsByTech(conn: Conn, r: Range, techId?: number): Map<number, number> {
  const rows = conn
    .select({ tech: learningTech.techId, n: count() })
    .from(learningTech)
    .innerJoin(learnings, eq(learnings.id, learningTech.learningId))
    .where(and(inRange(learnedAt, r), techId ? eq(learningTech.techId, techId) : undefined))
    .groupBy(learningTech.techId)
    .all();
  return new Map(rows.map((x) => [x.tech, x.n]));
}

interface Span {
  first: string;
  last: string;
}

/** The first and last day each technology was used, over all time, by its tasks' work and its learnings. */
function usedSpans(conn: Conn, techId?: number): Map<number, Span> {
  const byTasks = conn
    .select({
      tech: taskTech.techId,
      first: sql<string | null>`date(min(${sources.mergedAt}))`,
      last: sql<string | null>`date(max(${sources.mergedAt}))`,
    })
    .from(taskTech)
    .innerJoin(taskSources, eq(taskSources.taskId, taskTech.taskId))
    .innerJoin(sources, eq(sources.id, taskSources.sourceId))
    .where(and(isNotNull(sources.mergedAt), techId ? eq(taskTech.techId, techId) : undefined))
    .groupBy(taskTech.techId)
    .all();
  const byLearnings = conn
    .select({
      tech: learningTech.techId,
      first: sql<string | null>`date(min(${learnedAt}))`,
      last: sql<string | null>`date(max(${learnedAt}))`,
    })
    .from(learningTech)
    .innerJoin(learnings, eq(learnings.id, learningTech.learningId))
    .where(techId ? eq(learningTech.techId, techId) : undefined)
    .groupBy(learningTech.techId)
    .all();
  const spans = new Map<number, Span>();
  for (const { tech, first, last } of [...byTasks, ...byLearnings]) {
    if (!first || !last) continue;
    const seen = spans.get(tech);
    spans.set(tech, {
      first: seen && seen.first < first ? seen.first : first,
      last: seen && seen.last > last ? seen.last : last,
    });
  }
  return spans;
}

/** new: first used in the period; else more, as many or fewer tasks than in the previous period. */
function trend(period: Period, now: number, before: number | null, firstUsed: string | null): Trend | null {
  if (!period.from || before === null) return null;
  if (firstUsed && firstUsed >= period.from) return "new";
  if (now > before) return "growing";
  if (now < before) return "fading";
  return "steady";
}

function techUsage(conn: Conn, period: Period): TechUsage[] {
  const r = range(period.from, period.to);
  const now = taskCountsByTech(conn, r);
  const learned = learningCountsByTech(conn, r);
  const before = period.previous ? taskCountsByTech(conn, range(period.previous.from, period.previous.to)) : null;
  const ids = [...new Set([...now.keys(), ...learned.keys(), ...(before?.keys() ?? [])])];
  if (!ids.length) return [];
  const spans = usedSpans(conn);
  return conn
    .select({ id: technologies.id, name: technologies.name, kind: technologies.kind })
    .from(technologies)
    .where(inArray(technologies.id, ids))
    .all()
    .map((t) => {
      const tasksNow = now.get(t.id) ?? 0;
      const tasksBefore = before ? (before.get(t.id) ?? 0) : null;
      const span = spans.get(t.id);
      return {
        ...t,
        tasks: tasksNow,
        learnings: learned.get(t.id) ?? 0,
        previous_tasks: tasksBefore,
        trend: trend(period, tasksNow, tasksBefore, span?.first ?? null),
        first_used: span?.first ?? null,
        last_used: span?.last ?? null,
      };
    })
    .sort((a, b) => b.tasks - a.tasks || b.learnings - a.learnings || a.name.localeCompare(b.name));
}

function repoShares(conn: Conn, r: Range): Profile["repos"] {
  const w = workRows(conn, r);
  const n = countDistinct(w.taskId);
  return conn.select({ repo: w.repo, tasks: n }).from(w).groupBy(w.repo).orderBy(desc(n), w.repo).all();
}

/** The profile over a period: totals, technologies with their trend, tasks per repository. */
export function profile(conn: Conn, q: PeriodQuery, today = new Date()): Profile {
  const period = resolvePeriod(q, today);
  const r = range(period.from, period.to);
  return {
    period,
    totals: totals(conn, r),
    previous_totals: period.previous ? totals(conn, range(period.previous.from, period.previous.to)) : null,
    technologies: techUsage(conn, period),
    repos: repoShares(conn, r),
  };
}

/** Every month from the one of `from` to the one of `to` (YYYY-MM), both included. */
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.slice(0, 7).split("-").map(Number);
  const end = to.slice(0, 7);
  for (let month = from.slice(0, 7); month <= end;) {
    out.push(month);
    if (++m > 12) [y, m] = [y + 1, 1];
    month = `${y}-${String(m).padStart(2, "0")}`;
  }
  return out;
}

/** A technology over a period: first and last use, tasks per month and the technologies used with it. */
export function techProfile(conn: Conn, id: number, q: PeriodQuery, today = new Date()): TechProfile {
  const tech = conn
    .select({ id: technologies.id, name: technologies.name, kind: technologies.kind })
    .from(technologies)
    .where(eq(technologies.id, id))
    .get();
  if (!tech) throw notFound(`technology ${id} not found`);
  const period = resolvePeriod(q, today);
  const r = range(period.from, period.to);
  const span = usedSpans(conn, id).get(id);
  const w = workRows(conn, r, { tech: id });
  const perMonth = new Map(
    conn
      .select({ month: w.month, tasks: countDistinct(w.taskId) })
      .from(w)
      .groupBy(w.month)
      .all()
      .map((x) => [x.month, x.tasks]),
  );
  const start = period.from ?? span?.first;
  const other = alias(taskTech, "other");
  const shared = count();
  return {
    ...tech,
    period,
    first_used: span?.first ?? null,
    last_used: span?.last ?? null,
    tasks: taskCountsByTech(conn, r, id).get(id) ?? 0,
    learnings: learningCountsByTech(conn, r, id).get(id) ?? 0,
    months: start ? monthsBetween(start, period.to).map((m) => ({ month: m, tasks: perMonth.get(m) ?? 0 })) : [],
    related: conn
      .select({ id: technologies.id, name: technologies.name, kind: technologies.kind, tasks: shared })
      .from(taskTech)
      .innerJoin(other, and(eq(other.taskId, taskTech.taskId), ne(other.techId, id)))
      .innerJoin(technologies, eq(technologies.id, other.techId))
      .where(and(eq(taskTech.techId, id), inArray(taskTech.taskId, tasksIn(conn, r))))
      .groupBy(technologies.id)
      .orderBy(desc(shared), technologies.name)
      .limit(10)
      .all(),
  };
}
