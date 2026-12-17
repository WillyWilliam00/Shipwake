// The activity heatmap: one cell per day, like a contribution graph, and the work of one day.
import { z } from "zod";
import { sourceKindSchema } from "./entry.ts";
import { daySchema, fromNotAfterTo, fromNotAfterToError, periodFields } from "./profile.ts";
import { taskRefSchema } from "./records.ts";

const id = z.number().int();

export const HEATMAP_METRICS = ["tasks", "sources"] as const;

const activityFilters = {
  repo: z.string().min(1).optional(),
  /** A technology id. */
  tech: z.coerce.number().int().positive().optional(),
};

/** Filters of a day's work. */
export const activityFilterSchema = z.object(activityFilters);
export type ActivityFilter = z.infer<typeof activityFilterSchema>;

export const heatmapQuerySchema = z
  .object({ ...periodFields, ...activityFilters, by: z.enum(HEATMAP_METRICS).default("tasks") })
  .refine(fromNotAfterTo, fromNotAfterToError);

export const heatmapSchema = z.object({
  /** The days the grid covers: `from` is the first recorded work for all time (today when there is none). */
  from: daySchema,
  to: daySchema,
  by: z.enum(HEATMAP_METRICS),
  /** Only days with work, oldest first. tasks: tasks worked on that day; sources: PRs merged and commits. */
  days: z.array(z.object({ date: daySchema, count: z.number() })),
  total: z.number(),
  max: z.number(),
});
export type Heatmap = z.infer<typeof heatmapSchema>;

export const dayWorkSchema = z.object({
  date: daySchema,
  tasks: z.array(
    taskRefSchema.extend({
      /** The PRs and commits of that day. */
      sources: z.array(
        z.object({
          id,
          kind: sourceKindSchema,
          ref: z.string(),
          label: z.string(),
          url: z.string(),
          title: z.string().nullable(),
          merged_at: z.string(),
        }),
      ),
    }),
  ),
});
export type DayWork = z.infer<typeof dayWorkSchema>;

export const dayParamSchema = z.object({ date: daySchema });
