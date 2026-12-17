// Drizzle tables. FTS5 virtual tables and their triggers are not declared here: they are in the custom migration
// `fts` (drizzle-kit generate --custom), see backend/AGENTS.md.
import { sql } from "drizzle-orm";
import {
  check,
  customType,
  type AnySQLiteColumn,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

/** TEXT compared case-insensitively (COLLATE NOCASE): repository and technology names. Drizzle has no collation option. */
const nocaseText = customType<{ data: string; driverData: string }>({ dataType: () => "text COLLATE NOCASE" });

/** UTC timestamp like 2026-11-02T10:00:00Z, the format of every date column. */
const now = sql`(strftime('%Y-%m-%dT%H:%M:%SZ','now'))`;

/** Key-value state (last_collect_at). */
export const meta = sqliteTable("meta", {
  key: text().primaryKey(),
  value: text().notNull(),
});

export const technologies = sqliteTable(
  "technologies",
  {
    id: integer().primaryKey(),
    name: nocaseText().notNull().unique(),
    kind: text({ enum: ["language", "framework", "platform", "service", "tool", "library"] })
      .notNull()
      .default("tool"),
    parentId: integer("parent_id").references((): AnySQLiteColumn => technologies.id, {
      onDelete: "set null",
    }),
    /** Created by an entry, not reviewed by the owner yet. */
    isNew: integer("is_new", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [check("technologies_kind", sql`${t.kind} IN ('language','framework','platform','service','tool','library')`)],
);

/** A link to a technology, removed with it. */
const techIdColumn = () =>
  integer("tech_id")
    .notNull()
    .references(() => technologies.id, { onDelete: "cascade" });

/** Every name of a technology, its own included, by normalized key: lookups only ever hit this table. */
export const techAliases = sqliteTable(
  "tech_aliases",
  {
    aliasNorm: text("alias_norm").primaryKey(),
    alias: text().notNull(),
    techId: techIdColumn(),
  },
  (t) => [index("tech_aliases_tech").on(t.techId)],
);

/** One task per ticket; without a ticket, `key` is derived from the earliest source. */
export const tasks = sqliteTable(
  "tasks",
  {
    id: integer().primaryKey(),
    repo: text().notNull(),
    key: text().notNull(),
    ticket: text(),
    title: text().notNull(),
    summary: text().notNull().default(""),
    problem: text().notNull().default(""),
    solution: text().notNull().default(""),
    /** Comma-separated ("a, b"), for full-text search. */
    keywords: text().notNull().default(""),
    /** Canonical technology names, denormalized for full-text search. */
    techs: text().notNull().default(""),
    firstAt: text("first_at"),
    lastAt: text("last_at"),
    createdAt: text("created_at").notNull().default(now),
    updatedAt: text("updated_at").notNull().default(now),
  },
  (t) => [unique("tasks_repo_key").on(t.repo, t.key), index("tasks_last_at").on(t.lastAt)],
);

/** PRs and commits. state: pending (collected, waiting for an agent), done (recorded), skipped. */
export const sources = sqliteTable(
  "sources",
  {
    id: integer().primaryKey(),
    repo: text().notNull(),
    kind: text({ enum: ["pr", "commit"] }).notNull(),
    ref: text().notNull(),
    branch: text(),
    url: text(),
    title: text(),
    mergedAt: text("merged_at"),
    additions: integer(),
    deletions: integer(),
    state: text({ enum: ["pending", "done", "skipped"] })
      .notNull()
      .default("pending"),
    note: text(),
    collectedAt: text("collected_at").notNull().default(now),
    /** When an agent recorded it (state done), to estimate the time the rest of the queue needs. */
    recordedAt: text("recorded_at"),
  },
  (t) => [
    unique("sources_repo_kind_ref").on(t.repo, t.kind, t.ref),
    index("sources_state").on(t.state),
    index("sources_recorded_at").on(t.recordedAt),
    // the profile and the heatmap select work by date
    index("sources_merged_at").on(t.mergedAt),
    check("sources_kind", sql`${t.kind} IN ('pr','commit')`),
    check("sources_state", sql`${t.state} IN ('pending','done','skipped')`),
  ],
);

/** Many-to-many: a PR closing several tickets belongs to one task per ticket. */
export const taskSources = sqliteTable(
  "task_sources",
  {
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.sourceId] }), index("task_sources_source").on(t.sourceId)],
);

export const learnings = sqliteTable(
  "learnings",
  {
    id: integer().primaryKey(),
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "set null" }),
    title: text().notNull(),
    body: text().notNull(),
    keywords: text().notNull().default(""),
    techs: text().notNull().default(""),
    learnedAt: text("learned_at"),
    createdAt: text("created_at").notNull().default(now),
  },
  (t) => [unique("learnings_task_title").on(t.taskId, t.title), index("learnings_learned_at").on(t.learnedAt)],
);

export const taskTech = sqliteTable(
  "task_tech",
  {
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    techId: techIdColumn(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.techId] }), index("task_tech_tech").on(t.techId)],
);

export const learningTech = sqliteTable(
  "learning_tech",
  {
    learningId: integer("learning_id")
      .notNull()
      .references(() => learnings.id, { onDelete: "cascade" }),
    techId: techIdColumn(),
  },
  (t) => [primaryKey({ columns: [t.learningId, t.techId] }), index("learning_tech_tech").on(t.techId)],
);

/** Repositories seen by collect. pending-approval: found for the first time, its sources wait for the owner. */
export const repos = sqliteTable(
  "repos",
  {
    name: nocaseText().primaryKey(),
    state: text({ enum: ["approved", "excluded", "pending-approval"] })
      .notNull()
      .default("pending-approval"),
    firstSeenAt: text("first_seen_at").notNull().default(now),
    decidedAt: text("decided_at"),
  },
  (t) => [check("repos_state", sql`${t.state} IN ('approved','excluded','pending-approval')`)],
);

/**
 * Names the owner marked "not a technology": `shipwake add` drops them. One row per normalized name; `tech` groups
 * the names of one ignored technology (its canonical name and aliases), so unignoring any of them restores the group.
 */
export const ignoredTechs = sqliteTable(
  "ignored_techs",
  {
    nameNorm: text("name_norm").primaryKey(),
    name: text().notNull(),
    tech: text().notNull(),
    ignoredAt: text("ignored_at").notNull().default(now),
  },
  (t) => [index("ignored_techs_tech").on(t.tech)],
);

/** Collections and their progress, written while `shipwake collect` runs, so the server can follow one from any process. */
export const collectRuns = sqliteTable(
  "collect_runs",
  {
    id: integer().primaryKey(),
    status: text({ enum: ["running", "finished", "failed"] })
      .notNull()
      .default("running"),
    since: text().notNull(),
    startedAt: text("started_at").notNull().default(now),
    finishedAt: text("finished_at"),
    /** Set on every progress write: a running collection that stopped updating was killed or crashed. */
    updatedAt: text("updated_at").notNull().default(now),
    /** The repository being collected. */
    current: text(),
    reposDone: integer("repos_done").notNull().default(0),
    reposTotal: integer("repos_total").notNull().default(0),
    prs: integer().notNull().default(0),
    commits: integer().notNull().default(0),
    skipped: integer().notNull().default(0),
    /** Repositories that failed (the collection goes on). */
    errors: integer().notNull().default(0),
    /** Why the collection as a whole failed. */
    error: text(),
    /** Set on a first collect without --since: it went back only this many days. */
    firstCollectDays: integer("first_collect_days"),
  },
  (t) => [check("collect_runs_status", sql`${t.status} IN ('running','finished','failed')`)],
);

/**
 * One counter per area of data, bumped by triggers (custom migration `fts`) on every write, so the server can tell
 * which areas another process changed and tell the web UI what to refetch.
 */
export const changeCounters = sqliteTable("change_counters", {
  area: text({ enum: ["tasks", "techs", "learnings", "repos", "queue", "collect"] }).primaryKey(),
  version: integer().notNull().default(0),
});
