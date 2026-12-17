// Corrections after the fact: edit or delete a learning, edit a task (fields, keywords, technologies), split a task
// recorded with several tickets. Shared by the CLI and the API; every change runs in one transaction and full-text
// search follows through the triggers.
import { learningFields, taskFields, type EditResult } from "@shipwake/shared";
import { and, eq, isNull, like, ne, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Conn } from "../db/client.ts";
import { learnings, learningTech, tasks, taskSources, taskTech, technologies } from "../db/schema.ts";
import { formatIssues, joinKeywords, nowIso, refreshDates, splitKeywords } from "./entries.ts";
import { invalid, notFound } from "./errors.ts";
import { lookup, newTechsSince, refreshDenormalized, requireTech, resolve, techIds } from "./techs.ts";

/** Validate one field with the rule `shipwake add` uses. */
function checkField(schema: z.ZodType<string, string>, name: string, value: string): string {
  const parsed = schema.safeParse(value, { reportInput: true });
  if (!parsed.success) {
    const details = formatIssues(parsed.error, `--${name}`);
    throw invalid(details.join("; "), details);
  }
  return parsed.data;
}

interface KeywordChange {
  /** Replace every keyword. */
  set?: string[] | undefined;
  add?: string[] | undefined;
  remove?: string[] | undefined;
}

function keywordsAfter(current: string, { set, add = [], remove = [] }: KeywordChange): string {
  const drop = new Set(remove.map((k) => k.trim().toLowerCase()));
  const kept = (k: string) => !drop.has(k.trim().toLowerCase());
  return joinKeywords((set ?? splitKeywords(current)).filter(kept), add.filter(kept));
}

interface TechChange {
  /** Replace every technology (names; unknown ones are created). */
  set?: string[] | undefined;
  add?: string[] | undefined;
  remove?: string[] | undefined;
}

/** Ids to link and unlink. Removing needs a known name; adding creates new technologies (refusing ignored names). */
function techChanges(conn: Conn, current: { id: number; name: string }[], change: TechChange) {
  let add = change.add ?? [];
  let remove = change.remove ?? [];
  if (change.set) {
    const kept = new Set<number>();
    add = [...add];
    for (const name of change.set) {
      const row = lookup(conn, name);
      if (row && current.some((c) => c.id === row.id)) kept.add(row.id);
      else add.push(name);
    }
    remove = [...remove, ...current.filter((c) => !kept.has(c.id)).map((c) => c.name)];
  }
  return {
    unlink: remove.map((name) => requireTech(conn, name).id),
    link: add.map((name) => resolve(conn, name)),
  };
}

export interface TaskPatch {
  title?: string | undefined;
  summary?: string | undefined;
  problem?: string | undefined;
  solution?: string | undefined;
  keywords?: KeywordChange;
  technologies?: TechChange;
}

const currentTechs = (conn: Conn, link: typeof taskTech | typeof learningTech, owner: number) => {
  const ownerColumn = "taskId" in link ? link.taskId : link.learningId;
  return conn
    .select({ id: technologies.id, name: technologies.name })
    .from(link)
    .innerJoin(technologies, eq(technologies.id, link.techId))
    .where(eq(ownerColumn, owner))
    .all();
};

/** Change a task's text, keywords and technologies. Removing a technology does not touch the task's learnings. */
export function editTask(conn: Conn, id: number, patch: TaskPatch): EditResult {
  return conn.transaction(
    (tx) => {
      const task = tx.select().from(tasks).where(eq(tasks.id, id)).get();
      if (!task) throw notFound(`task ${id} not found`);
      const before = techIds(tx);
      const changed: string[] = [];
      const set: Partial<typeof tasks.$inferInsert> = {};
      for (const key of ["title", "summary", "problem", "solution"] as const) {
        const value = patch[key];
        if (value === undefined) continue;
        const checked = checkField(taskFields[key], key, value);
        if (checked !== task[key]) {
          set[key] = checked;
          changed.push(key);
        }
      }
      const keywords = keywordsAfter(task.keywords, patch.keywords ?? {});
      if (keywords !== task.keywords) {
        set.keywords = keywords;
        changed.push("keywords");
      }
      const { unlink, link } = techChanges(tx, currentTechs(tx, taskTech, id), patch.technologies ?? {});
      let techsChanged = false;
      for (const techId of unlink) {
        const r = tx
          .delete(taskTech)
          .where(and(eq(taskTech.taskId, id), eq(taskTech.techId, techId)))
          .run();
        if (r.changes) techsChanged = true;
      }
      for (const techId of link) {
        if (tx.insert(taskTech).values({ taskId: id, techId }).onConflictDoNothing().run().changes) techsChanged = true;
      }
      if (techsChanged) changed.push("technologies");
      if (changed.length) {
        tx.update(tasks)
          .set({ ...set, updatedAt: nowIso() })
          .where(eq(tasks.id, id))
          .run();
        refreshDenormalized(tx, [id]);
      }
      return {
        id,
        action: changed.length ? "updated" : "unchanged",
        changed,
        new_technologies: newTechsSince(tx, before),
      };
    },
    { behavior: "immediate" },
  );
}

export interface LearningPatch {
  title?: string | undefined;
  body?: string | undefined;
  keywords?: KeywordChange;
  technologies?: TechChange;
}

/** Change a learning. This is how a wrong title is fixed: `shipwake add` matches learnings by title. */
export function editLearning(conn: Conn, id: number, patch: LearningPatch): EditResult {
  return conn.transaction(
    (tx) => {
      const l = tx.select().from(learnings).where(eq(learnings.id, id)).get();
      if (!l) throw notFound(`learning ${id} not found`);
      const before = techIds(tx);
      const changed: string[] = [];
      const set: Partial<typeof learnings.$inferInsert> = {};
      for (const key of ["title", "body"] as const) {
        const value = patch[key];
        if (value === undefined) continue;
        const checked = checkField(learningFields[key], key, value);
        if (checked !== l[key]) {
          set[key] = checked;
          changed.push(key);
        }
      }
      if (set.title) {
        const sameTask = l.taskId === null ? isNull(learnings.taskId) : eq(learnings.taskId, l.taskId);
        const clash = tx
          .select({ id: learnings.id })
          .from(learnings)
          .where(and(sameTask, eq(learnings.title, set.title), ne(learnings.id, id)))
          .get();
        if (clash) throw invalid(`the task already has a learning titled ${JSON.stringify(set.title)}`);
      }
      const keywords = keywordsAfter(l.keywords, patch.keywords ?? {});
      if (keywords !== l.keywords) {
        set.keywords = keywords;
        changed.push("keywords");
      }
      const { unlink, link } = techChanges(tx, currentTechs(tx, learningTech, id), patch.technologies ?? {});
      let techsChanged = false;
      for (const techId of unlink) {
        const r = tx
          .delete(learningTech)
          .where(and(eq(learningTech.learningId, id), eq(learningTech.techId, techId)))
          .run();
        if (r.changes) techsChanged = true;
      }
      for (const techId of link) {
        if (tx.insert(learningTech).values({ learningId: id, techId }).onConflictDoNothing().run().changes) {
          techsChanged = true;
        }
        // as in `shipwake add`: a learning's technologies are also technologies of its task
        if (l.taskId) tx.insert(taskTech).values({ taskId: l.taskId, techId }).onConflictDoNothing().run();
      }
      if (techsChanged) changed.push("technologies");
      if (Object.keys(set).length) tx.update(learnings).set(set).where(eq(learnings.id, id)).run();
      if (techsChanged) refreshDenormalized(tx, l.taskId ? [l.taskId] : [], [id]);
      return {
        id,
        action: changed.length ? "updated" : "unchanged",
        changed,
        new_technologies: newTechsSince(tx, before),
      };
    },
    { behavior: "immediate" },
  );
}

export function deleteLearning(conn: Conn, id: number): { deleted: number; title: string; task_id: number | null } {
  return conn.transaction((tx) => {
    const l = tx
      .select({ title: learnings.title, taskId: learnings.taskId })
      .from(learnings)
      .where(eq(learnings.id, id))
      .get();
    if (!l) throw notFound(`learning ${id} not found`);
    tx.delete(learnings).where(eq(learnings.id, id)).run(); // learning_tech cascades, the FTS trigger follows
    return { deleted: id, title: l.title, task_id: l.taskId };
  });
}

// ---------------------------------------------------------------- split

const TICKET_KEY = /^[A-Z][A-Z0-9_]*-\d+$/i;

/** The keys of a ticket field that holds several ("ABC-578 ABC-580"), or null when it is one ticket. */
export function ticketKeys(ticket: string | null): string[] | null {
  const parts = (ticket ?? "").split(/[\s,;]+/).filter(Boolean);
  if (parts.length < 2 || !parts.every((p) => TICKET_KEY.test(p))) return null;
  return [...new Set(parts.map((p) => p.toUpperCase()))];
}

export interface SplitCandidate {
  id: number;
  repo: string;
  ticket: string;
  title: string;
  keys: string[];
}

/** Tasks recorded with several tickets in one, to split with `shipwake task split`. */
export function splitCandidates(conn: Conn): SplitCandidate[] {
  return conn
    .select({ id: tasks.id, repo: tasks.repo, ticket: tasks.ticket, title: tasks.title })
    .from(tasks)
    .where(or(like(tasks.ticket, "% %"), like(tasks.ticket, "%,%"), like(tasks.ticket, "%;%")))
    .orderBy(tasks.id)
    .all()
    .flatMap((t) => {
      const keys = ticketKeys(t.ticket);
      return keys && t.ticket ? [{ ...t, ticket: t.ticket, keys }] : [];
    });
}

export interface SplitResult {
  from: { id: number; ticket: string };
  tasks: { id: number; ticket: string; action: "created" | "merged" }[];
}

/**
 * Turn a task whose ticket holds several keys into one task per key, each linked to the same sources and starting
 * with a copy of the summary, problem, solution, keywords, technologies and learnings, to be refined afterwards. A
 * key that already has its own task keeps its text; it only gains the links, the keywords and technologies, and the
 * learnings it does not have yet. The original task is then deleted.
 */
export function splitTask(conn: Conn, id: number): SplitResult {
  return conn.transaction(
    (tx) => {
      const t = tx.select().from(tasks).where(eq(tasks.id, id)).get();
      if (!t) throw notFound(`task ${id} not found`);
      const keys = ticketKeys(t.ticket);
      if (!keys || !t.ticket) {
        throw invalid(`task ${id} has ${t.ticket ? `one ticket (${t.ticket})` : "no ticket"}: nothing to split`);
      }
      const sourceIds = tx
        .select({ id: taskSources.sourceId })
        .from(taskSources)
        .where(eq(taskSources.taskId, id))
        .all();
      const techs = tx.select({ id: taskTech.techId }).from(taskTech).where(eq(taskTech.taskId, id)).all();
      const own = tx.select().from(learnings).where(eq(learnings.taskId, id)).orderBy(learnings.id).all();
      const out: SplitResult["tasks"] = [];
      for (const key of keys) {
        const existing = tx
          .select()
          .from(tasks)
          .where(and(eq(tasks.repo, t.repo), eq(tasks.key, key), ne(tasks.id, id)))
          .get();
        let taskId: number;
        if (existing) {
          taskId = existing.id;
          tx.update(tasks)
            .set({ keywords: joinKeywords(existing.keywords, t.keywords), updatedAt: nowIso() })
            .where(eq(tasks.id, taskId))
            .run();
        } else {
          taskId = tx
            .insert(tasks)
            .values({
              repo: t.repo,
              key,
              ticket: key,
              title: t.title,
              summary: t.summary,
              problem: t.problem,
              solution: t.solution,
              keywords: t.keywords,
              createdAt: t.createdAt,
              updatedAt: nowIso(),
            })
            .returning({ id: tasks.id })
            .get().id;
        }
        for (const s of sourceIds)
          tx.insert(taskSources).values({ taskId, sourceId: s.id }).onConflictDoNothing().run();
        for (const x of techs) tx.insert(taskTech).values({ taskId, techId: x.id }).onConflictDoNothing().run();
        const copied: number[] = [];
        for (const l of own) {
          const copy = tx
            .insert(learnings)
            .values({
              taskId,
              title: l.title,
              body: l.body,
              keywords: l.keywords,
              learnedAt: l.learnedAt,
              createdAt: l.createdAt,
            })
            .onConflictDoNothing()
            .returning({ id: learnings.id })
            .get();
          if (!copy) continue;
          tx.insert(learningTech)
            .select(
              tx
                .select({ learningId: sql<number>`${copy.id}`.as("learning_id"), techId: learningTech.techId })
                .from(learningTech)
                .where(eq(learningTech.learningId, l.id)),
            )
            .run();
          copied.push(copy.id);
        }
        refreshDates(tx, taskId);
        refreshDenormalized(tx, [taskId], copied);
        out.push({ id: taskId, ticket: key, action: existing ? "merged" : "created" });
      }
      tx.delete(learnings).where(eq(learnings.taskId, id)).run();
      tx.delete(tasks).where(eq(tasks.id, id)).run();
      return { from: { id, ticket: t.ticket }, tasks: out };
    },
    { behavior: "immediate" },
  );
}
