// "Your profile": what the recorded work says about its author, over a period. Computed from the database only.
import { z } from "zod";
import { kindSchema } from "./entry.ts";

const id = z.number().int();
/** A calendar day, YYYY-MM-DD (UTC, like every date Shipwake stores). */
export const daySchema = z.iso.date();

/** A period: both days included. Without `from` it starts at the first recorded work (all time); `to` defaults to today. */
export const fromNotAfterTo = (q: { from?: string | undefined; to?: string | undefined }) =>
  !q.from || !q.to || q.from <= q.to;
export const fromNotAfterToError = { message: "must not be after to", path: ["from"] };
export const periodFields = { from: daySchema.optional(), to: daySchema.optional() };

export const periodQuerySchema = z.object(periodFields).refine(fromNotAfterTo, fromNotAfterToError);
export type PeriodQuery = z.infer<typeof periodQuerySchema>;

export const periodSchema = z.object({
  /** null: all time. */
  from: daySchema.nullable(),
  to: daySchema,
  /** The period of the same length just before, for trends; null for all time. */
  previous: z.object({ from: daySchema, to: daySchema }).nullable(),
});
export type Period = z.infer<typeof periodSchema>;

export const profileTotalsSchema = z.object({
  /** Tasks with work (a PR merged or a commit) in the period. */
  tasks: z.number(),
  prs: z.number(),
  commits: z.number(),
  repos: z.number(),
  learnings: z.number(),
  /** Days with at least one PR merged or commit. */
  active_days: z.number(),
});
export type ProfileTotals = z.infer<typeof profileTotalsSchema>;

/**
 * new: first used in this period; growing / fading: more / fewer tasks than in the previous period of the same
 * length; steady: as many. null for all time (nothing to compare with).
 */
export const TRENDS = ["new", "growing", "steady", "fading"] as const;
export const trendSchema = z.enum(TRENDS);
export type Trend = z.infer<typeof trendSchema>;

export const techUsageSchema = z.object({
  id,
  name: z.string(),
  kind: kindSchema,
  /** In the period. */
  tasks: z.number(),
  learnings: z.number(),
  /** In the previous period; null for all time. */
  previous_tasks: z.number().nullable(),
  trend: trendSchema.nullable(),
  /** Over all time: the first and last day it was used in a task or a learning. */
  first_used: daySchema.nullable(),
  last_used: daySchema.nullable(),
});
export type TechUsage = z.infer<typeof techUsageSchema>;

export const profileSchema = z.object({
  period: periodSchema,
  totals: profileTotalsSchema,
  /** Same counts over the previous period; null for all time. */
  previous_totals: profileTotalsSchema.nullable(),
  /** Technologies used in the period or the previous one, most tasks first. */
  technologies: z.array(techUsageSchema),
  /** Tasks per repository in the period, most first. */
  repos: z.array(z.object({ repo: z.string(), tasks: z.number() })),
});
export type Profile = z.infer<typeof profileSchema>;

/** A technology over time: on its page. */
export const techProfileSchema = z.object({
  id,
  name: z.string(),
  kind: kindSchema,
  period: periodSchema,
  first_used: daySchema.nullable(),
  last_used: daySchema.nullable(),
  /** In the period. */
  tasks: z.number(),
  learnings: z.number(),
  /** Tasks per month (YYYY-MM) in the period, every month present, zeros included. */
  months: z.array(z.object({ month: z.string(), tasks: z.number() })),
  /** Technologies most often tagged on the same tasks in the period, most shared first (at most 10). */
  related: z.array(z.object({ id, name: z.string(), kind: kindSchema, tasks: z.number() })),
});
export type TechProfile = z.infer<typeof techProfileSchema>;
