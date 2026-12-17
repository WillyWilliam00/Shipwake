// GET /api/activity: queue progress, the latest collection and the change counters. A few small queries, cheap enough
// for the web UI to poll every second.
import { firstCollect, type Activity, type Area, type CollectRun, type QueueProgress } from "@shipwake/shared";
import { desc, eq, gte, isNotNull, and } from "drizzle-orm";
import type { Conn } from "../db/client.ts";
import { changeCounters, collectRuns, sources, tasks, taskSources } from "../db/schema.ts";
import { queueCounts } from "./collect.ts";

/** The change counters (bumped by triggers on every write), by area. */
function changeCounts(conn: Conn): Record<Area, number> {
  const out: Record<Area, number> = { tasks: 0, techs: 0, learnings: 0, repos: 0, queue: 0, collect: 0 };
  for (const r of conn.select().from(changeCounters).all()) out[r.area] = r.version;
  return out;
}

const ETA_SAMPLE = 10;
const ETA_WINDOW_MS = 2 * 3600_000;

/** The queue counts, the last recorded task, and the time the pending sources need at the latest recordings' pace. */
function queueProgress(conn: Conn, now = Date.now()): QueueProgress {
  const counts = queueCounts(conn);
  const last = conn
    .select({ task_id: tasks.id, title: tasks.title, recorded_at: sources.recordedAt })
    .from(sources)
    .innerJoin(taskSources, eq(taskSources.sourceId, sources.id))
    .innerJoin(tasks, eq(tasks.id, taskSources.taskId))
    .where(isNotNull(sources.recordedAt))
    .orderBy(desc(sources.recordedAt), desc(sources.id))
    .get();
  // recorded sources of the last two hours, newest first: the average gap between them is the pace
  const since = new Date(now - ETA_WINDOW_MS).toISOString().replace(/\.\d{3}Z$/, "Z");
  const recent = conn
    .select({ at: sources.recordedAt })
    .from(sources)
    .where(and(isNotNull(sources.recordedAt), gte(sources.recordedAt, since)))
    .orderBy(desc(sources.recordedAt))
    .limit(ETA_SAMPLE)
    .all()
    .map((r) => Date.parse(r.at ?? ""));
  let eta: number | null = null;
  if (counts.pending && recent.length >= 2) {
    const pace = (recent[0] - recent.at(-1)!) / (recent.length - 1) / 1000;
    eta = Math.round(pace * counts.pending);
  }
  return {
    ...counts,
    last_recorded: last?.recorded_at ? { ...last, recorded_at: last.recorded_at } : null,
    eta_seconds: eta,
  };
}

/** The latest collection, running or not; null when none was ever run. */
function lastCollectRun(conn: Conn): CollectRun | null {
  const r = conn.select().from(collectRuns).orderBy(desc(collectRuns.id)).limit(1).get();
  if (!r) return null;
  return {
    id: r.id,
    status: r.status,
    since: r.since,
    started_at: r.startedAt,
    finished_at: r.finishedAt,
    updated_at: r.updatedAt,
    current: r.current,
    repos_done: r.reposDone,
    repos_total: r.reposTotal,
    prs: r.prs,
    commits: r.commits,
    skipped: r.skipped,
    errors: r.errors,
    error: r.error,
    first_collect: r.firstCollectDays ? firstCollect(r.since, r.firstCollectDays) : null,
  };
}

/** How long after the last recording the activity stays active (an agent is working through the queue). */
const ACTIVE_AFTER_RECORDING_MS = 60_000;

/** A running collection whose progress has not moved for this long is considered dead (killed or crashed). */
const STALE_COLLECT_MS = 120_000;

/** Everything GET /api/activity returns. */
export function activity(conn: Conn, now = Date.now()): Activity {
  const queue = queueProgress(conn, now);
  const collect = lastCollectRun(conn);
  const recordedAt = queue.last_recorded ? Date.parse(queue.last_recorded.recorded_at) : NaN;
  // a running collection that stopped writing progress was killed or crashed: still reported, no longer active
  const collecting = collect?.status === "running" && now - Date.parse(collect.updated_at) < STALE_COLLECT_MS;
  const active = collecting || now - recordedAt < ACTIVE_AFTER_RECORDING_MS;
  return { active, queue, collect, counters: changeCounts(conn) };
}
