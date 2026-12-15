// Corrections after the fact: edit or delete a learning, edit a task (fields, keywords, technologies),
// delete an unused technology, split a task recorded with several tickets. Shared by the CLI and the web API;
// every change runs in one transaction and full-text search follows through the triggers.
import { all, get, nowIso, run, transaction, type DB } from "./db.ts";
import { joinKeywords, refreshDates, schema, validate } from "./entries.ts";
import { lookup, refreshDenormalized, resolve } from "./techs.ts";

export class EditError extends Error {}

const splitKeywords = (s: string) => (s ? s.split(", ").filter(Boolean) : []);

/** Validate a field with the same rule `devlog add` uses (schema/entry.schema.json). */
function checkField(path: string[], value: string): string {
  const node = path.reduce((n: any, key) => (key === "items" ? n.items : n.properties[key]), schema());
  const errors = validate(value, node, `--${path.at(-1)}`);
  if (errors.length) throw new EditError(errors.join("; "));
  return value.trim();
}

function keywordsAfter(current: string, { set, add = [], remove = [] }: { set?: string[]; add?: string[]; remove?: string[] }): string {
  const drop = new Set(remove.map((k) => k.trim().toLowerCase()));
  const base = set ?? splitKeywords(current);
  return joinKeywords(base.filter((k) => !drop.has(k.trim().toLowerCase())), add.filter((k) => !drop.has(k.trim().toLowerCase())));
}

function techIds(db: DB, names: string[], { create }: { create: boolean }): number[] {
  return names.map((name) => {
    if (create) return resolve(db, name);
    const row = lookup(db, name);
    if (!row) throw new EditError(`unknown technology: ${name}`);
    return Number(row.id);
  });
}

export interface TaskPatch {
  title?: string; summary?: string; problem?: string; solution?: string;
  add_keywords?: string[]; remove_keywords?: string[]; add_techs?: string[]; remove_techs?: string[];
}

export interface EditResult { id: number; action: "updated" | "unchanged"; changed: string[]; new_technologies: string[] }

const newTechsSince = (db: DB, before: Set<number>) =>
  all(db, "SELECT id, name FROM technologies WHERE is_new = 1").filter((r) => !before.has(r.id)).map((r) => r.name as string);

/** Change a task's text, keywords and technologies. Removing a technology does not touch the task's learnings. */
export function editTask(db: DB, id: number, patch: TaskPatch): EditResult {
  return transaction(db, () => {
    const task = get(db, "SELECT * FROM tasks WHERE id = ?", [id]);
    if (!task) throw new EditError(`task ${id} not found`);
    const before = new Set(all(db, "SELECT id FROM technologies").map((r) => r.id));
    const changed: string[] = [];
    const fields: Record<string, string> = {};
    for (const key of ["title", "summary", "problem", "solution"] as const) {
      if (patch[key] === undefined) continue;
      const value = checkField(["task", key], patch[key]!);
      if (value !== task[key]) { fields[key] = value; changed.push(key); }
    }
    const keywords = keywordsAfter(task.keywords, { add: patch.add_keywords, remove: patch.remove_keywords });
    if (keywords !== task.keywords) { fields.keywords = keywords; changed.push("keywords"); }
    let techsChanged = false;
    for (const techId of techIds(db, patch.remove_techs ?? [], { create: false })) {
      techsChanged = Number(run(db, "DELETE FROM task_tech WHERE task_id = ? AND tech_id = ?", [id, techId]).changes) > 0 || techsChanged;
    }
    for (const techId of techIds(db, patch.add_techs ?? [], { create: true })) {
      techsChanged = Number(run(db, "INSERT OR IGNORE INTO task_tech(task_id, tech_id) VALUES (?, ?)", [id, techId]).changes) > 0 || techsChanged;
    }
    if (techsChanged) changed.push("technologies");
    if (changed.length) {
      const sets = Object.keys(fields).map((k) => `${k} = :${k}`);
      run(db, `UPDATE tasks SET ${[...sets, "updated_at = :now"].join(", ")} WHERE id = :id`, { ...fields, now: nowIso(), id });
      refreshDenormalized(db, [id]);
    }
    return { id, action: changed.length ? "updated" : "unchanged", changed, new_technologies: newTechsSince(db, before) };
  });
}

export interface LearningPatch {
  title?: string; body?: string;
  /** replace all keywords */
  keywords?: string[];
  add_keywords?: string[]; remove_keywords?: string[]; add_techs?: string[]; remove_techs?: string[];
}

/** Change a learning. This is how a wrong title is fixed: `devlog add` matches learnings by title. */
export function editLearning(db: DB, id: number, patch: LearningPatch): EditResult {
  return transaction(db, () => {
    const l = get(db, "SELECT * FROM learnings WHERE id = ?", [id]);
    if (!l) throw new EditError(`learning ${id} not found`);
    const before = new Set(all(db, "SELECT id FROM technologies").map((r) => r.id));
    const changed: string[] = [];
    const fields: Record<string, string> = {};
    for (const key of ["title", "body"] as const) {
      if (patch[key] === undefined) continue;
      const value = checkField(["learnings", "items", key], patch[key]!);
      if (value !== l[key]) { fields[key] = value; changed.push(key); }
    }
    if (fields.title && get(db, "SELECT 1 FROM learnings WHERE task_id IS ? AND title = ? AND id != ?", [l.task_id, fields.title, id])) {
      throw new EditError(`the task already has a learning titled ${JSON.stringify(fields.title)}`);
    }
    const keywords = keywordsAfter(l.keywords, { set: patch.keywords, add: patch.add_keywords, remove: patch.remove_keywords });
    if (keywords !== l.keywords) { fields.keywords = keywords; changed.push("keywords"); }
    let techsChanged = false;
    for (const techId of techIds(db, patch.remove_techs ?? [], { create: false })) {
      techsChanged = Number(run(db, "DELETE FROM learning_tech WHERE learning_id = ? AND tech_id = ?", [id, techId]).changes) > 0 || techsChanged;
    }
    for (const techId of techIds(db, patch.add_techs ?? [], { create: true })) {
      techsChanged = Number(run(db, "INSERT OR IGNORE INTO learning_tech(learning_id, tech_id) VALUES (?, ?)", [id, techId]).changes) > 0 || techsChanged;
      // as in `devlog add`: a learning's technologies are also technologies of its task
      if (l.task_id) run(db, "INSERT OR IGNORE INTO task_tech(task_id, tech_id) VALUES (?, ?)", [l.task_id, techId]);
    }
    if (techsChanged) changed.push("technologies");
    if (Object.keys(fields).length) {
      run(db, `UPDATE learnings SET ${Object.keys(fields).map((k) => `${k} = :${k}`).join(", ")} WHERE id = :id`, { ...fields, id });
    }
    if (techsChanged) refreshDenormalized(db, l.task_id ? [l.task_id] : [], [id]);
    return { id, action: changed.length ? "updated" : "unchanged", changed, new_technologies: newTechsSince(db, before) };
  });
}

export function deleteLearning(db: DB, id: number): { deleted: number; title: string; task_id: number | null } {
  return transaction(db, () => {
    const l = get(db, "SELECT id, title, task_id FROM learnings WHERE id = ?", [id]);
    if (!l) throw new EditError(`learning ${id} not found`);
    run(db, "DELETE FROM learnings WHERE id = ?", [id]); // learning_tech cascades, the FTS trigger follows
    return { deleted: id, title: l.title, task_id: l.task_id };
  });
}

/** Delete a technology that no task or learning uses any more (`devlog tech review` lists them). */
export function deleteTech(db: DB, name: string): { deleted: string; aliases: number } {
  return transaction(db, () => {
    const row = lookup(db, name);
    if (!row) throw new EditError(`unknown technology: ${name}`);
    const tasks = Number(get(db, "SELECT count(*) AS n FROM task_tech WHERE tech_id = ?", [row.id])!.n);
    const learnings = Number(get(db, "SELECT count(*) AS n FROM learning_tech WHERE tech_id = ?", [row.id])!.n);
    if (tasks || learnings) {
      throw new EditError(`${row.name} is still linked to ${tasks} task(s) and ${learnings} learning(s); remove it with devlog task edit --remove-tech or devlog learning edit --remove-tech, merge it with devlog tech merge, or drop it everywhere with devlog tech ignore`);
    }
    const aliases = Number(get(db, "SELECT count(*) AS n FROM tech_aliases WHERE tech_id = ?", [row.id])!.n);
    run(db, "UPDATE technologies SET parent_id = NULL WHERE parent_id = ?", [row.id]);
    run(db, "DELETE FROM technologies WHERE id = ?", [row.id]); // aliases cascade
    return { deleted: row.name, aliases };
  });
}

// ---------------------------------------------------------------- split

const TICKET_KEY = /^[A-Z][A-Z0-9_]*-\d+$/i;

/** The keys of a ticket field that holds several ("EATWS-578 EATWS-580"), or null when it is one ticket. */
export function ticketKeys(ticket: string | null): string[] | null {
  const parts = (ticket ?? "").split(/[\s,;]+/).filter(Boolean);
  if (parts.length < 2 || !parts.every((p) => TICKET_KEY.test(p))) return null;
  return [...new Set(parts.map((p) => p.toUpperCase()))];
}

/** Tasks recorded before devlog 0.2.0 with several tickets in one, to split with `devlog task split`. */
export function splitCandidates(db: DB): { id: number; repo: string; ticket: string; title: string; keys: string[] }[] {
  return all(db, "SELECT id, repo, ticket, title FROM tasks WHERE ticket LIKE '% %' OR ticket LIKE '%,%' OR ticket LIKE '%;%' ORDER BY id")
    .map((t) => ({ ...t, keys: ticketKeys(t.ticket) }))
    .filter((t) => t.keys) as { id: number; repo: string; ticket: string; title: string; keys: string[] }[];
}

export interface SplitResult { from: { id: number; ticket: string }; tasks: { id: number; ticket: string; action: "created" | "merged" }[] }

/**
 * Turn a task whose ticket holds several keys into one task per key, each linked to the same sources and
 * starting with a copy of the summary, problem, solution, keywords, technologies and learnings, to be
 * refined afterwards. A key that already has its own task keeps its text; it only gains the links, the
 * keywords and technologies, and the learnings it does not have yet. The original task is then deleted.
 */
export function splitTask(db: DB, id: number): SplitResult {
  return transaction(db, () => {
    const t = get(db, "SELECT * FROM tasks WHERE id = ?", [id]);
    if (!t) throw new EditError(`task ${id} not found`);
    const keys = ticketKeys(t.ticket);
    if (!keys) throw new EditError(`task ${id} has ${t.ticket ? `one ticket (${t.ticket})` : "no ticket"}: nothing to split`);
    const sources = all(db, "SELECT source_id FROM task_sources WHERE task_id = ?", [id]).map((r) => r.source_id);
    const techs = all(db, "SELECT tech_id FROM task_tech WHERE task_id = ?", [id]).map((r) => r.tech_id);
    const learnings = all(db, "SELECT * FROM learnings WHERE task_id = ? ORDER BY id", [id]);
    const out: SplitResult["tasks"] = [];
    for (const key of keys) {
      const existing = get(db, "SELECT * FROM tasks WHERE repo = ? AND key = ? AND id != ?", [t.repo, key, id]);
      let taskId: number;
      if (existing) {
        taskId = existing.id;
        const keywords = joinKeywords(existing.keywords, t.keywords);
        run(db, "UPDATE tasks SET keywords = ?, updated_at = ? WHERE id = ?", [keywords, nowIso(), taskId]);
      } else {
        taskId = Number(run(db, `INSERT INTO tasks(repo, key, ticket, title, summary, problem, solution, keywords, created_at, updated_at)
          VALUES (:repo, :key, :key, :title, :summary, :problem, :solution, :keywords, :created_at, :now)`,
        { repo: t.repo, key, title: t.title, summary: t.summary, problem: t.problem, solution: t.solution, keywords: t.keywords, created_at: t.created_at, now: nowIso() }).lastInsertRowid);
      }
      for (const s of sources) run(db, "INSERT OR IGNORE INTO task_sources(task_id, source_id) VALUES (?, ?)", [taskId, s]);
      for (const x of techs) run(db, "INSERT OR IGNORE INTO task_tech(task_id, tech_id) VALUES (?, ?)", [taskId, x]);
      const learningIds: number[] = [];
      for (const l of learnings) {
        const copy = run(db, `INSERT OR IGNORE INTO learnings(task_id, title, body, keywords, learned_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
          [taskId, l.title, l.body, l.keywords, l.learned_at, l.created_at]);
        if (!Number(copy.changes)) continue;
        const newId = Number(copy.lastInsertRowid);
        run(db, "INSERT INTO learning_tech(learning_id, tech_id) SELECT ?, tech_id FROM learning_tech WHERE learning_id = ?", [newId, l.id]);
        learningIds.push(newId);
      }
      refreshDates(db, taskId);
      refreshDenormalized(db, [taskId], learningIds);
      out.push({ id: taskId, ticket: key, action: existing ? "merged" : "created" });
    }
    run(db, "DELETE FROM learnings WHERE task_id = ?", [id]);
    run(db, "DELETE FROM tasks WHERE id = ?", [id]);
    return { from: { id, ticket: t.ticket }, tasks: out };
  });
}
