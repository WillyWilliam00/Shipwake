// The activity heatmap (one cell per day, like a contribution graph) and the work of one day, filterable by
// repository and technology. Same dating as the profile: the day (UTC) a PR was merged or a commit was made.
import type { ActivityFilter, DayWork, Heatmap, heatmapQuerySchema } from "@shipwake/shared";
import { countDistinct, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Conn } from "../db/client.ts";
import { range, resolvePeriod, workRows } from "./profile.ts";
import { sourceLabel, sourceUrl } from "./tasks.ts";

/** The first day with recorded work, if any. */
function firstWorkDay(conn: Conn): string | null {
  const w = workRows(conn, { lo: null, hi: "9999" });
  return (
    conn
      .select({ day: sql<string | null>`min(${w.day})` })
      .from(w)
      .get()?.day ?? null
  );
}

/**
 * Days with work in a period: tasks worked on, or PRs and commits, per day. For all time the grid starts at the first
 * recorded work whatever the filters, so that switching filters keeps the same grid.
 */
export function heatmap(conn: Conn, q: z.output<typeof heatmapQuerySchema>, today = new Date()): Heatmap {
  const period = resolvePeriod(q, today);
  const from = period.from ?? firstWorkDay(conn) ?? period.to;
  const w = workRows(conn, range(from, period.to), { repo: q.repo, tech: q.tech });
  const counted = q.by === "tasks" ? w.taskId : w.sourceId;
  const n = countDistinct(counted);
  const days = conn.select({ date: w.day, count: n }).from(w).groupBy(w.day).orderBy(w.day).all();
  const total = conn.select({ n }).from(w).get()?.n ?? 0;
  return { from, to: period.to, by: q.by, days, total, max: Math.max(0, ...days.map((d) => d.count)) };
}

/** The tasks worked on one day, each with that day's PRs and commits, in the order they happened. */
export function dayWork(conn: Conn, date: string, f: ActivityFilter = {}): DayWork {
  const w = workRows(conn, range(date, date), f);
  const rows = conn.select().from(w).orderBy(w.mergedAt, w.sourceId).all();
  const tasks = new Map<number, DayWork["tasks"][number]>();
  for (const r of rows) {
    const task = tasks.get(r.taskId) ?? {
      id: r.taskId,
      repo: r.repo,
      ticket: r.ticket,
      title: r.taskTitle,
      sources: [],
    };
    const source = { kind: r.kind, repo: r.sourceRepo, ref: r.ref, url: r.url };
    task.sources.push({
      id: r.sourceId,
      kind: r.kind,
      ref: r.ref,
      label: sourceLabel(source),
      url: sourceUrl(source),
      title: r.title,
      merged_at: r.mergedAt,
    });
    tasks.set(r.taskId, task);
  }
  return { date, tasks: [...tasks.values()] };
}
