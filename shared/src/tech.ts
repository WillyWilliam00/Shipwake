// Technologies: the list, a technology's page, "Where from?", review, merge and "Not a technology".
import { z } from "zod";
import { KINDS, kindSchema, sourceKindSchema } from "./entry.ts";
import { learningSchema, taskRefSchema } from "./records.ts";

const id = z.number().int();
const nullableText = z.string().nullable();

export const techSummarySchema = z.object({
  id,
  name: z.string(),
  kind: kindSchema,
  /** Created by an entry and not reviewed yet. */
  is_new: z.boolean(),
  parent: nullableText,
  tasks: z.number(),
  learnings: z.number(),
  /** Other names that resolve to it (not its own name). */
  aliases: z.array(z.string()),
});
export type TechSummary = z.infer<typeof techSummarySchema>;

export const techListQuerySchema = z.object({ new: z.enum(["0", "1"]).optional() });

export const techListSchema = z.object({
  technologies: z.array(techSummarySchema),
  kinds: z.array(kindSchema).default([...KINDS]),
});

export const techDetailSchema = z.object({
  id,
  name: z.string(),
  kind: kindSchema,
  is_new: z.boolean(),
  parent_id: id.nullable(),
  parent: nullableText,
  created_at: z.string(),
  aliases: z.array(z.string()),
  children: z.array(z.object({ id, name: z.string() })),
  /** Over every year, whatever `year` filters below. */
  counts: z.object({ tasks: z.number(), learnings: z.number() }),
  learnings: z.array(learningSchema),
  tasks: z.array(taskRefSchema.extend({ summary: z.string(), last_at: nullableText })),
  years: z.array(z.number()),
  year: z.number().nullable(),
});
export type TechDetail = z.infer<typeof techDetailSchema>;

export const techDetailQuerySchema = z.object({ year: z.coerce.number().int().min(1970).max(9999).optional() });

const originSourceSchema = z.object({
  id,
  kind: sourceKindSchema,
  repo: z.string(),
  ref: z.string(),
  /** Always a link: the recorded URL, or the GitHub one built from repo and ref. */
  url: z.string(),
  title: nullableText,
  merged_at: nullableText,
  /** "acme/shop#12" for a PR, "acme/shop@1a2b3c4" for a commit. */
  label: z.string(),
});

/** "Where from?": the tasks and learnings tagged with a technology, each with its PRs and commits. */
export const techOriginsSchema = z.object({
  id,
  name: z.string(),
  kind: kindSchema,
  is_new: z.boolean(),
  tasks: z.array(taskRefSchema.extend({ date: z.string(), sources: z.array(originSourceSchema) })),
  learnings: z.array(
    z.object({
      id,
      title: z.string(),
      task_id: id.nullable(),
      date: nullableText,
      task_title: nullableText,
      repo: nullableText,
      ticket: nullableText,
      sources: z.array(originSourceSchema),
    }),
  ),
});
export type TechOrigins = z.infer<typeof techOriginsSchema>;

export const techReviewSchema = z.strictObject({ kind: kindSchema.optional() });
export const reviewedSchema = z.object({ reviewed: z.string() });

/** Merge into another technology, named or by id. */
export const techMergeSchema = z.strictObject({ into: z.union([id, z.string().trim().min(1)]) });
export const mergedSchema = z.object({
  merged: z.string(),
  into: z.string(),
  tasks: z.number(),
  learnings: z.number(),
});

export const deletedTechSchema = z.object({ deleted: z.string(), aliases: z.number() });

export const ignoredTechSchema = z.object({ name: z.string(), aliases: z.array(z.string()), ignored_at: z.string() });
export type IgnoredTech = z.infer<typeof ignoredTechSchema>;

export const ignoredListSchema = z.object({ ignored: z.array(ignoredTechSchema) });

/** "Not a technology": a known technology or a name Shipwake has not seen yet. */
export const techIgnoreSchema = z.strictObject({ name: z.string().trim().min(1) });
export const ignoreResultSchema = z.object({
  ignored: z.string(),
  names: z.array(z.string()),
  tasks: z.number(),
  learnings: z.number(),
});
export const unignoreResultSchema = z.object({ unignored: z.string(), names: z.array(z.string()) });
