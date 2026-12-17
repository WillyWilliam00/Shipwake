// `shipwake add`: validate an entry against the shared Zod schema and write it in one transaction.
import { entrySchema, type AddResult, type Entry } from "@shipwake/shared";
import { and, eq, max, min, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Conn } from "../db/client.ts";
import { learnings, learningTech, repos, sources, tasks, taskSources, taskTech } from "../db/schema.ts";
import { invalid } from "./errors.ts";
import { isIgnored, newTechsSince, refreshDenormalized, resolve, techIds } from "./techs.ts";

type ParsedEntry = z.output<typeof entrySchema>;

/** Zod issues as `$.path: message` lines (the format agents read to fix an entry). */
export function formatIssues(error: { issues: readonly z.core.$ZodIssue[] }, root = "$"): string[] {
  return error.issues.flatMap((issue) => {
    const path = [root, ...issue.path.map((p) => (typeof p === "number" ? `[${p}]` : `.${String(p)}`))].join("");
    switch (issue.code) {
      case "unrecognized_keys":
        return issue.keys.map((k) => `${path}.${k}: unknown field`);
      case "invalid_type":
        return [`${path}: ${issue.input === undefined ? "is required" : `expected ${issue.expected}`}`];
      case "invalid_value":
        return [`${path}: must be one of ${issue.values.map(String).join(", ")}`];
      default:
        return [`${path}: ${issue.message}`];
    }
  });
}

/** Validate an entry: every problem at once, as `$.path: message` lines. */
export function validate(value: unknown): { ok: true; entry: ParsedEntry } | { ok: false; errors: string[] } {
  const parsed = entrySchema.safeParse(value, { reportInput: true });
  return parsed.success ? { ok: true, entry: parsed.data } : { ok: false, errors: formatIssues(parsed.error) };
}

/** Stable key of a task within its repo: the ticket, or a synthetic key from the earliest source. */
export function taskKey(entry: Pick<Entry, "task" | "sources">): string {
  const ticket = (entry.task.ticket ?? "").trim();
  if (ticket) return ticket.toUpperCase();
  const first = [...entry.sources].sort(
    (a, b) =>
      (a.merged_at ?? "").localeCompare(b.merged_at ?? "") ||
      a.kind.localeCompare(b.kind) ||
      a.ref.localeCompare(b.ref),
  )[0];
  const ref = first.kind === "pr" ? first.ref.replace(/^#/, "") : first.ref.slice(0, 12);
  return `~${first.kind}:${first.repo}#${ref}`;
}

/** Keywords as stored ("a, b"): the lists joined, trimmed, without case-insensitive duplicates. */
export function joinKeywords(...lists: (string[] | string | undefined)[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    const items = typeof list === "string" ? (list ? list.split(", ") : []) : (list ?? []);
    for (const raw of items) {
      const k = raw.trim();
      if (k && !seen.has(k.toLowerCase())) {
        seen.add(k.toLowerCase());
        out.push(k);
      }
    }
  }
  return out.join(", ");
}

export const splitKeywords = (s: string) => (s ? s.split(", ").filter(Boolean) : []);

export const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, "Z");

/** first_at / last_at always reflect every source linked to the task. */
export function refreshDates(conn: Conn, taskId: number): void {
  const range = conn
    .select({ lo: min(sources.mergedAt), hi: max(sources.mergedAt) })
    .from(taskSources)
    .innerJoin(sources, eq(sources.id, taskSources.sourceId))
    .where(eq(taskSources.taskId, taskId))
    .get();
  conn
    .update(tasks)
    .set({ firstAt: range?.lo ?? null, lastAt: range?.hi ?? null })
    .where(
      and(
        eq(tasks.id, taskId),
        sql`(${tasks.firstAt} IS NOT ${range?.lo ?? null} OR ${tasks.lastAt} IS NOT ${range?.hi ?? null})`,
      ),
    )
    .run();
}

/** Upsert one entry in one transaction. Idempotent: adding the same entry twice changes nothing. */
export function add(conn: Conn, input: unknown): AddResult {
  const checked = validate(input);
  if (!checked.ok) throw invalid("the entry is invalid", checked.errors);
  const entry = checked.entry;
  const t = entry.task;
  const key = taskKey(entry);
  const ticket = (t.ticket ?? "").trim().toUpperCase() || null;
  const dates = entry.sources
    .map((s) => s.merged_at)
    .filter((d): d is string => !!d)
    .sort();

  return conn.transaction(
    (tx) => {
      const before = techIds(tx);
      // names the owner marked "not a technology" are dropped (and reported), never an error
      const ignored = new Set<string>();
      const keep = (name: string | null | undefined): name is string => {
        if (!name) return false;
        if (!isIgnored(tx, name)) return true;
        ignored.add(name.trim());
        return false;
      };
      const existing = tx
        .select()
        .from(tasks)
        .where(and(eq(tasks.repo, t.repo), eq(tasks.key, key)))
        .get();
      const fields = { title: t.title, summary: t.summary, problem: t.problem ?? "", solution: t.solution ?? "" };
      let taskId: number;
      let action: AddResult["action"] = "created";
      if (existing) {
        taskId = existing.id;
        const keywords = joinKeywords(existing.keywords, t.keywords);
        const changed =
          (Object.keys(fields) as (keyof typeof fields)[]).some((k) => existing[k] !== fields[k]) ||
          existing.keywords !== keywords ||
          existing.ticket !== ticket;
        action = changed ? "updated" : "unchanged";
        if (changed) {
          tx.update(tasks)
            .set({ ...fields, keywords, ticket, updatedAt: nowIso() })
            .where(eq(tasks.id, taskId))
            .run();
        }
      } else {
        taskId = tx
          .insert(tasks)
          .values({ repo: t.repo, key, ticket, ...fields, keywords: joinKeywords(t.keywords) })
          .returning({ id: tasks.id })
          .get().id;
      }

      // recording work in a repository approves it (only if collect has not seen it: a decision is never overridden)
      const now = nowIso();
      for (const repo of new Set([t.repo, ...entry.sources.map((s) => s.repo)])) {
        tx.insert(repos).values({ name: repo, state: "approved", decidedAt: now }).onConflictDoNothing().run();
      }
      for (const s of entry.sources) {
        // one source can belong to several tasks (a PR closing several tickets): link, never move
        const values = {
          repo: s.repo,
          kind: s.kind,
          ref: s.ref.replace(/^#/, ""),
          branch: s.branch ?? null,
          url: s.url ?? null,
          title: s.title ?? null,
          mergedAt: s.merged_at ?? null,
          additions: s.additions ?? null,
          deletions: s.deletions ?? null,
          state: "done" as const,
          recordedAt: now,
        };
        const sourceId = tx
          .insert(sources)
          .values(values)
          .onConflictDoUpdate({
            target: [sources.repo, sources.kind, sources.ref],
            set: {
              state: "done",
              recordedAt: sql`coalesce(${sources.recordedAt}, excluded.recorded_at)`,
              branch: sql`coalesce(excluded.branch, ${sources.branch})`,
              url: sql`coalesce(excluded.url, ${sources.url})`,
              title: sql`coalesce(excluded.title, ${sources.title})`,
              mergedAt: sql`coalesce(excluded.merged_at, ${sources.mergedAt})`,
              additions: sql`coalesce(excluded.additions, ${sources.additions})`,
              deletions: sql`coalesce(excluded.deletions, ${sources.deletions})`,
            },
          })
          .returning({ id: sources.id })
          .get().id;
        const linked = tx.insert(taskSources).values({ taskId, sourceId }).onConflictDoNothing().run().changes;
        if (linked && action === "unchanged") action = "updated";
      }
      refreshDates(tx, taskId);

      for (const tech of entry.technologies ?? []) {
        if (!keep(tech.name)) continue;
        const parent = tech.parent && keep(tech.parent) ? tech.parent : null;
        const techId = resolve(tx, tech.name, tech.kind, parent);
        tx.insert(taskTech).values({ taskId, techId }).onConflictDoNothing().run();
      }

      const learningIds: number[] = [];
      for (const item of entry.learnings ?? []) {
        const learnedAt = item.learned_at || dates.at(-1) || null;
        const old = tx
          .select()
          .from(learnings)
          .where(and(eq(learnings.taskId, taskId), eq(learnings.title, item.title)))
          .get();
        let id: number;
        if (old) {
          id = old.id;
          const keywords = joinKeywords(old.keywords, item.keywords);
          if (old.body !== item.body || old.keywords !== keywords || old.learnedAt !== learnedAt) {
            tx.update(learnings).set({ body: item.body, keywords, learnedAt }).where(eq(learnings.id, id)).run();
            if (action === "unchanged") action = "updated";
          }
        } else {
          id = tx
            .insert(learnings)
            .values({ taskId, title: item.title, body: item.body, keywords: joinKeywords(item.keywords), learnedAt })
            .returning({ id: learnings.id })
            .get().id;
          if (action === "unchanged") action = "updated";
        }
        for (const name of (item.technologies ?? []).filter(keep)) {
          const techId = resolve(tx, name);
          tx.insert(learningTech).values({ learningId: id, techId }).onConflictDoNothing().run();
          // a learning's technologies are also technologies of its task
          tx.insert(taskTech).values({ taskId, techId }).onConflictDoNothing().run();
        }
        learningIds.push(id);
      }

      refreshDenormalized(tx, [taskId], learningIds);
      return {
        task_id: taskId,
        key,
        action,
        learnings: learningIds,
        new_technologies: newTechsSince(tx, before),
        ignored_technologies: [...ignored],
      };
    },
    { behavior: "immediate" },
  );
}
