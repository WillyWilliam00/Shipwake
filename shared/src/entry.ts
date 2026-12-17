import { z } from "zod";

/** Kinds of technology. */
export const KINDS = ["language", "framework", "platform", "service", "tool", "library"] as const;
export const kindSchema = z.enum(KINDS);
export type Kind = z.infer<typeof kindSchema>;

const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** A string that must hold `min` to `max` characters once trimmed (the stored value is trimmed). */
const text = (min: number, max: number) => {
  let s = z.string().trim();
  if (min) s = s.min(min, `must have at least ${min} characters`);
  return s.max(max, `must have at most ${max} characters`);
};

const repoSchema = z.string().regex(REPO, "must be owner/name");
const keywordsSchema = z.array(text(1, 100)).max(40, "at most 40 items");

/** Fields of a task, shared by `shipwake add`, `shipwake task edit` and the API. */
export const taskFields = {
  title: text(3, 200).describe("What was done, as a short imperative or noun phrase."),
  summary: text(10, 4000).describe("Two to five sentences: what changed and why."),
  problem: text(0, 4000).describe("The problem or need, with exact error messages when there were any."),
  solution: text(0, 4000).describe("How it was solved, naming APIs, settings, files."),
  keywords: keywordsSchema.describe(
    "Search terms not already in the text: synonyms, error codes, API names, Italian/English variants.",
  ),
};

/** Fields of a learning, shared by `shipwake add`, `shipwake learning edit` and the API. */
export const learningFields = {
  title: text(5, 200).describe("The reusable insight, stated as a fact."),
  body: text(20, 4000).describe("Enough detail to apply it again without the original task."),
  technologies: z.array(text(1, 80)).max(10, "at most 10 items"),
  keywords: keywordsSchema,
};

export const sourceKindSchema = z.enum(["pr", "commit"]);

const entrySourceSchema = z.strictObject({
  repo: repoSchema,
  kind: sourceKindSchema,
  ref: text(1, 64).describe("PR number or full commit SHA."),
  branch: z.string().nullable().optional(),
  url: z.string().nullable().optional(),
  title: z.string().nullable().optional(),
  merged_at: z.string().nullable().optional().describe("ISO 8601 date-time when merged/committed."),
  additions: z.number().int().min(0).nullable().optional(),
  deletions: z.number().int().min(0).nullable().optional(),
});

/** One task (one ticket) with its PRs and commits, technologies and learnings: the input of `shipwake add`. */
export const entrySchema = z.strictObject({
  task: z.strictObject({
    repo: repoSchema.describe("owner/name of the main repository"),
    ticket: z
      .string()
      .max(100, "must have at most 100 characters")
      .nullable()
      .optional()
      .describe("Ticket key (e.g. SHOP-1234). Omit when there is none; a stable key is derived from the first source."),
    title: taskFields.title,
    summary: taskFields.summary,
    problem: taskFields.problem.optional(),
    solution: taskFields.solution.optional(),
    keywords: taskFields.keywords.optional(),
  }),
  sources: z.array(entrySourceSchema).min(1, "needs at least 1 item(s)"),
  technologies: z
    .array(
      z.strictObject({
        name: text(1, 80).describe("Canonical product name; aliases are normalized by shipwake."),
        kind: kindSchema.optional(),
        parent: z
          .string()
          .nullable()
          .optional()
          .describe("Platform or product this belongs to (e.g. SFRA -> Salesforce Commerce Cloud)."),
      }),
    )
    .max(30, "at most 30 items")
    .optional(),
  learnings: z
    .array(
      z.strictObject({
        title: learningFields.title,
        body: learningFields.body,
        technologies: learningFields.technologies.optional(),
        keywords: learningFields.keywords.optional(),
        learned_at: z.string().nullable().optional(),
      }),
    )
    .max(10, "at most 10 items")
    .optional(),
});

/** An entry as written by an agent (before trimming). */
export type Entry = z.input<typeof entrySchema>;

type JsonSchema = { [key: string]: unknown };

/** `{ anyOf: [{ type: "string", … }, { type: "null" }] }` -> `{ type: ["string", "null"], … }`, as agents read it best. */
function simplifyNullable(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(simplifyNullable);
  if (typeof node !== "object" || node === null) return node;
  const out: JsonSchema = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, simplifyNullable(v)]));
  const anyOf = out.anyOf as JsonSchema[] | undefined;
  if (anyOf?.length === 2 && anyOf[1]?.type === "null" && typeof anyOf[0]?.type === "string") {
    const { anyOf: _, ...rest } = out;
    return { ...anyOf[0], type: [anyOf[0].type, "null"], ...rest };
  }
  return out;
}

/**
 * The JSON Schema of the input of `shipwake add` (schema/entry.schema.json, printed by `shipwake schema`): one entry or an
 * array of entries, the entry generated from `entrySchema`.
 */
export function entryJsonSchema(): JsonSchema {
  const generated = z.toJSONSchema(entrySchema, { target: "draft-2020-12", io: "input" });
  const { $schema, ...entry } = simplifyNullable(generated) as JsonSchema;
  const ref = { $ref: "#/$defs/entry" };
  return {
    $schema,
    $id: "https://github.com/WillyWilliam00/Shipwake/schema/entry.schema.json",
    title: "Shipwake entry",
    description:
      "Input of `shipwake add`: one entry (an object) or an array of entries, recorded in order. An entry is one task (one ticket) with the PRs/commits that implemented it, the technologies involved and what was learned.",
    oneOf: [
      ref,
      {
        type: "array",
        description:
          "Several entries, recorded one after the other; an invalid entry stops there, the ones before it stay recorded.",
        items: ref,
      },
    ],
    $defs: {
      entry: {
        description:
          "One task (one ticket) with the PRs/commits that implemented it, the technologies involved and what was learned.",
        ...entry,
      },
    },
  };
}

/** Result of recording one entry. */
export const addResultSchema = z.object({
  task_id: z.number(),
  key: z.string(),
  action: z.enum(["created", "updated", "unchanged"]),
  learnings: z.array(z.number()),
  new_technologies: z.array(z.string()),
  ignored_technologies: z.array(z.string()),
});
export type AddResult = z.infer<typeof addResultSchema>;
