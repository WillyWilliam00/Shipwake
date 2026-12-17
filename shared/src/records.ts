// What the API returns about recorded work: tasks, learnings, sources, search results and the home page.
import { z } from "zod";
import { kindSchema, sourceKindSchema } from "./entry.ts";

const id = z.number().int();
const nullableText = z.string().nullable();

/** A task as a link: enough to name it. */
export const taskRefSchema = z.object({ id, repo: z.string(), ticket: nullableText, title: z.string() });
export type TaskRef = z.infer<typeof taskRefSchema>;

export const techRefSchema = z.object({ id, name: z.string(), kind: kindSchema });
export type TechRef = z.infer<typeof techRefSchema>;

/** A PR or commit linked to a task, with the other tasks it also belongs to (a PR closing several tickets). */
export const taskSourceSchema = z.object({
  id,
  kind: sourceKindSchema,
  repo: z.string(),
  ref: z.string(),
  branch: nullableText,
  url: nullableText,
  title: nullableText,
  merged_at: nullableText,
  additions: z.number().nullable(),
  deletions: z.number().nullable(),
  tasks: z.array(taskRefSchema),
});
export type TaskSource = z.infer<typeof taskSourceSchema>;

export const learningSchema = z.object({
  id,
  task_id: id.nullable(),
  title: z.string(),
  body: z.string(),
  keywords: z.array(z.string()),
  learned_at: nullableText,
  task_title: nullableText,
  repo: nullableText,
  ticket: nullableText,
  technologies: z.array(techRefSchema),
});
export type Learning = z.infer<typeof learningSchema>;

export const taskDetailSchema = z.object({
  id,
  repo: z.string(),
  key: z.string(),
  ticket: nullableText,
  title: z.string(),
  summary: z.string(),
  problem: z.string(),
  solution: z.string(),
  keywords: z.array(z.string()),
  first_at: nullableText,
  last_at: nullableText,
  created_at: z.string(),
  updated_at: z.string(),
  technologies: z.array(techRefSchema),
  sources: z.array(taskSourceSchema),
  related: z.array(taskRefSchema),
  learnings: z.array(learningSchema),
});
export type TaskDetail = z.infer<typeof taskDetailSchema>;

export const statsSchema = z.object({
  tasks: z.number(),
  learnings: z.number(),
  technologies: z.number(),
  new_technologies: z.number(),
  repos: z.number(),
  pending: z.number(),
});
export type Stats = z.infer<typeof statsSchema>;

/** Tasks grouped by ISO week (Monday) then repository, newest first. */
export const recentSchema = z.object({
  weeks: z.array(
    z.object({
      week: z.string(),
      repos: z.array(
        z.object({
          repo: z.string(),
          tasks: z.array(
            taskRefSchema.extend({
              summary: z.string(),
              first_at: nullableText,
              last_at: nullableText,
              learnings: z.number(),
              technologies: z.array(techRefSchema),
            }),
          ),
        }),
      ),
    }),
  ),
  /** Pass as `before` to get the weeks before these; null when there is nothing older. */
  next_before: nullableText,
});
export type Recent = z.infer<typeof recentSchema>;

export const recentQuerySchema = z.object({
  weeks: z.coerce.number().int().min(1).max(520).default(6),
  before: z.iso.datetime({ offset: true }).or(z.iso.date()).optional(),
});

export const searchResultSchema = z.object({
  type: z.enum(["task", "learning"]),
  id,
  title: z.string(),
  repo: nullableText,
  ticket: nullableText,
  date: nullableText,
  /** Names of its technologies. */
  technologies: z.array(z.string()),
  /** Matches are wrapped in \u0002 … \u0003 (escape the text, then turn them into <mark>). */
  snippet: z.string(),
  score: z.number(),
  task_id: id.nullable(),
  /** PRs and commits of the task (of the learning's task), each with the other tasks it also belongs to. */
  sources: z.array(
    z.object({
      kind: sourceKindSchema,
      repo: z.string(),
      ref: z.string(),
      url: nullableText,
      tasks: z.array(taskRefSchema.omit({ repo: true })),
    }),
  ),
});
export type SearchResult = z.infer<typeof searchResultSchema>;

export const searchQuerySchema = z.object({
  q: z.string().trim().default(""),
  tech: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});

export const searchResponseSchema = z.object({ query: z.string(), results: z.array(searchResultSchema) });

/** Changing a task or a learning: the result. */
export const editResultSchema = z.object({
  id,
  action: z.enum(["updated", "unchanged"]),
  changed: z.array(z.string()),
  new_technologies: z.array(z.string()),
});
export type EditResult = z.infer<typeof editResultSchema>;

const fieldList = z.array(z.string().trim().min(1));

/** PATCH /api/tasks/:id. Lists replace the current keywords and technologies. */
export const taskPatchSchema = z.strictObject({
  title: z.string().optional(),
  summary: z.string().optional(),
  problem: z.string().optional(),
  solution: z.string().optional(),
  keywords: fieldList.optional(),
  technologies: fieldList.optional(),
});

/** PATCH /api/learnings/:id. Lists replace the current keywords and technologies. */
export const learningPatchSchema = z.strictObject({
  title: z.string().optional(),
  body: z.string().optional(),
  keywords: fieldList.optional(),
  technologies: fieldList.optional(),
});

export const deletedLearningSchema = z.object({ deleted: id, title: z.string(), task_id: id.nullable() });
