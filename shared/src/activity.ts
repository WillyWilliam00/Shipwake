// GET /api/activity: what the web UI polls (every second while `active`, every 15 s otherwise and on window focus)
// to show progress and refetch only the areas whose counter moved.
import { z } from "zod";
import { firstCollectSchema, queueCountsSchema } from "./setup.ts";

/** Areas of data, each with a counter that every write to it bumps. */
export const AREAS = ["tasks", "techs", "learnings", "repos", "queue", "collect"] as const;
export const areaSchema = z.enum(AREAS);
export type Area = z.infer<typeof areaSchema>;

/** Queue progress: the counts, the last recorded task and an estimate of the time the pending sources need. */
export const queueProgressSchema = queueCountsSchema.extend({
  last_recorded: z.object({ task_id: z.number(), title: z.string(), recorded_at: z.string() }).nullable(),
  /** From the pace of the latest recordings; null when there is no recent pace or nothing is pending. */
  eta_seconds: z.number().nullable(),
});
export type QueueProgress = z.infer<typeof queueProgressSchema>;

/** A collection's progress, whether the web UI or the CLI started it. */
export const collectRunSchema = z.object({
  id: z.number(),
  status: z.enum(["running", "finished", "failed"]),
  since: z.string(),
  started_at: z.string(),
  finished_at: z.string().nullable(),
  /** Last progress write; a running collection that stopped updating (killed, crashed) is not `active`. */
  updated_at: z.string(),
  /** The repository being collected. */
  current: z.string().nullable(),
  repos_done: z.number(),
  repos_total: z.number(),
  prs: z.number(),
  commits: z.number(),
  skipped: z.number(),
  /** Repositories that failed. */
  errors: z.number(),
  /** Why the collection failed as a whole. */
  error: z.string().nullable(),
  /** Set on a first collect without --since: how far back it went and how to go further. */
  first_collect: firstCollectSchema.nullable(),
});
export type CollectRun = z.infer<typeof collectRunSchema>;

export const activitySchema = z.object({
  /**
   * True while a collection runs (and wrote progress in the last 2 minutes) or something was recorded in the last 60
   * seconds: poll every second.
   */
  active: z.boolean(),
  queue: queueProgressSchema,
  /** The latest collection, running or not; null when none was ever run. */
  collect: collectRunSchema.nullable(),
  /** Bumped by every write to the area: refetch the queries of the areas whose counter moved. */
  counters: z.record(areaSchema, z.number()),
});
export type Activity = z.infer<typeof activitySchema>;
