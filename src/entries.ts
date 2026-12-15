// `devlog add`: validate an entry against schema/entry.schema.json and write it in one transaction.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { all, get, nowIso, run, transaction, type DB } from "./db.ts";
import { isIgnored, refreshDenormalized, resolve } from "./techs.ts";
import type { AddResult, Entry } from "./types.ts";

export class EntryError extends Error {
  errors: string[];
  constructor(errors: string[]) {
    super(errors.join("; "));
    this.errors = errors;
  }
}

type Schema = Record<string, any>;
let cached: Schema | undefined;
export const schemaPath = () => join(import.meta.dirname, "..", "schema", "entry.schema.json");
export const schema = (): Schema => (cached ??= JSON.parse(readFileSync(schemaPath(), "utf8")));

const isType: Record<string, (v: unknown) => boolean> = {
  object: (v) => typeof v === "object" && v !== null && !Array.isArray(v),
  array: Array.isArray,
  string: (v) => typeof v === "string",
  integer: Number.isInteger,
  number: (v) => typeof v === "number",
  boolean: (v) => typeof v === "boolean",
  null: (v) => v === null,
};

/** Validate against the subset of JSON Schema that entry.schema.json uses. */
export function validate(value: unknown, node: Schema = schema(), path = "$"): string[] {
  if (node.type) {
    const types: string[] = Array.isArray(node.type) ? node.type : [node.type];
    if (!types.some((t) => isType[t](value))) return [`${path}: expected ${types.join(" or ")}`];
  }
  if (node.enum && !node.enum.includes(value)) return [`${path}: must be one of ${node.enum.join(", ")}`];
  const errors: string[] = [];
  if (typeof value === "string") {
    if (value.trim().length < (node.minLength ?? 0)) errors.push(`${path}: must have at least ${node.minLength} characters`);
    if (value.length > (node.maxLength ?? Infinity)) errors.push(`${path}: must have at most ${node.maxLength} characters`);
    if (node.pattern && !new RegExp(node.pattern, "u").test(value)) errors.push(`${path}: does not match ${node.pattern}`);
  }
  if (typeof value === "number" && node.minimum != null && value < node.minimum) errors.push(`${path}: must be >= ${node.minimum}`);
  if (Array.isArray(value)) {
    if (value.length < (node.minItems ?? 0)) errors.push(`${path}: needs at least ${node.minItems} item(s)`);
    if (value.length > (node.maxItems ?? Infinity)) errors.push(`${path}: at most ${node.maxItems} items`);
    value.forEach((item, i) => errors.push(...validate(item, node.items ?? {}, `${path}[${i}]`)));
  }
  if (isType.object(value)) {
    const obj = value as Record<string, unknown>;
    const props: Schema = node.properties ?? {};
    for (const key of node.required ?? []) if (!(key in obj)) errors.push(`${path}.${key}: is required`);
    for (const [key, item] of Object.entries(obj)) {
      if (key in props) errors.push(...validate(item, props[key], `${path}.${key}`));
      else if (node.additionalProperties === false) errors.push(`${path}.${key}: unknown field`);
    }
  }
  return errors;
}

/** Stable key of a task within its repo: the ticket, or a synthetic key from the earliest source. */
export function taskKey(entry: Entry): string {
  const ticket = (entry.task.ticket ?? "").trim();
  if (ticket) return ticket.toUpperCase();
  const first = [...entry.sources].sort((a, b) =>
    (a.merged_at ?? "").localeCompare(b.merged_at ?? "") || a.kind.localeCompare(b.kind) || a.ref.localeCompare(b.ref))[0];
  const ref = first.kind === "pr" ? first.ref.replace(/^#/, "") : first.ref.slice(0, 12);
  return `~${first.kind}:${first.repo}#${ref}`;
}

export function joinKeywords(...lists: (string[] | string | undefined)[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    const items = typeof list === "string" ? (list ? list.split(", ") : []) : (list ?? []);
    for (let k of items) {
      k = k.trim();
      if (k && !seen.has(k.toLowerCase())) {
        seen.add(k.toLowerCase());
        out.push(k);
      }
    }
  }
  return out.join(", ");
}

/** first_at / last_at always reflect every source linked to the task. */
export function refreshDates(db: DB, taskId: number): void {
  run(db, `UPDATE tasks SET first_at = r.lo, last_at = r.hi
           FROM (SELECT min(s.merged_at) AS lo, max(s.merged_at) AS hi FROM task_sources x JOIN sources s ON s.id = x.source_id WHERE x.task_id = :id) AS r
           WHERE tasks.id = :id AND (first_at IS NOT r.lo OR last_at IS NOT r.hi)`, { id: taskId });
}

/** Upsert one entry. Idempotent: adding the same entry twice changes nothing. */
export function add(db: DB, entry: Entry): AddResult {
  const errors = validate(entry);
  if (errors.length) throw new EntryError(errors);
  const t = entry.task;
  const key = taskKey(entry);
  const ticket = (t.ticket ?? "").trim().toUpperCase() || null;
  const dates = entry.sources.map((s) => s.merged_at).filter((d): d is string => !!d).sort();

  return transaction(db, () => {
    const before = new Set(all(db, "SELECT id FROM technologies").map((r) => r.id));
    // names the owner marked "not a technology" are dropped (and reported), never an error
    const ignored = new Set<string>();
    const keep = (name: string | null | undefined): name is string => {
      if (!name) return false;
      if (!isIgnored(db, name)) return true;
      ignored.add(name.trim());
      return false;
    };
    const existing = get(db, "SELECT * FROM tasks WHERE repo = ? AND key = ?", [t.repo, key]);
    const fields = { title: t.title.trim(), summary: t.summary.trim(), problem: (t.problem ?? "").trim(), solution: (t.solution ?? "").trim() };
    let taskId: number;
    let action: AddResult["action"] = "created";
    if (existing) {
      taskId = existing.id;
      const keywords = joinKeywords(existing.keywords, t.keywords);
      const changed = Object.entries(fields).some(([k, v]) => existing[k] !== v) || existing.keywords !== keywords || existing.ticket !== ticket;
      action = changed ? "updated" : "unchanged";
      if (changed) {
        run(db, "UPDATE tasks SET title=:title, summary=:summary, problem=:problem, solution=:solution, keywords=:keywords, ticket=:ticket, updated_at=:now WHERE id=:id",
          { ...fields, keywords, ticket, now: nowIso(), id: taskId });
      }
    } else {
      taskId = Number(run(db, "INSERT INTO tasks(repo, key, ticket, title, summary, problem, solution, keywords) VALUES (:repo, :key, :ticket, :title, :summary, :problem, :solution, :keywords)",
        { repo: t.repo, key, ticket, ...fields, keywords: joinKeywords(t.keywords) }).lastInsertRowid);
    }

    const now = nowIso();
    // recording work in a repository approves it (only if collect has not seen it: a decision is never overridden)
    for (const repo of new Set([t.repo, ...entry.sources.map((s) => s.repo)])) {
      run(db, "INSERT INTO repos(name, state, decided_at) VALUES (?, 'approved', ?) ON CONFLICT(name) DO NOTHING", [repo, now]);
    }
    for (const s of entry.sources) {
      // one source can belong to several tasks (a PR closing several tickets): link, never move
      const sourceId = Number(get(db, `
        INSERT INTO sources(repo, kind, ref, branch, url, title, merged_at, additions, deletions, state)
        VALUES (:repo, :kind, :ref, :branch, :url, :title, :merged_at, :additions, :deletions, 'done')
        ON CONFLICT(repo, kind, ref) DO UPDATE SET
          state = 'done',
          branch = coalesce(excluded.branch, branch), url = coalesce(excluded.url, url),
          title = coalesce(excluded.title, title), merged_at = coalesce(excluded.merged_at, merged_at),
          additions = coalesce(excluded.additions, additions), deletions = coalesce(excluded.deletions, deletions)
        RETURNING id`, {
        repo: s.repo, kind: s.kind, ref: String(s.ref).replace(/^#/, ""),
        branch: s.branch ?? null, url: s.url ?? null, title: s.title ?? null, merged_at: s.merged_at ?? null,
        additions: s.additions ?? null, deletions: s.deletions ?? null,
      })!.id);
      const linked = run(db, "INSERT OR IGNORE INTO task_sources(task_id, source_id) VALUES (?, ?)", [taskId, sourceId]).changes;
      if (Number(linked) && action === "unchanged") action = "updated";
    }
    refreshDates(db, taskId);

    for (const tech of entry.technologies ?? []) {
      if (!keep(tech.name)) continue;
      const parent = tech.parent && keep(tech.parent) ? tech.parent : null;
      run(db, "INSERT OR IGNORE INTO task_tech(task_id, tech_id) VALUES (?, ?)", [taskId, resolve(db, tech.name, tech.kind, parent)]);
    }

    const learningIds: number[] = [];
    for (const item of entry.learnings ?? []) {
      const title = item.title.trim();
      const body = item.body.trim();
      const learnedAt = item.learned_at || dates.at(-1) || null;
      const old = get(db, "SELECT * FROM learnings WHERE task_id = ? AND title = ?", [taskId, title]);
      let id: number;
      if (old) {
        id = old.id;
        const keywords = joinKeywords(old.keywords, item.keywords);
        if (old.body !== body || old.keywords !== keywords || old.learned_at !== learnedAt) {
          run(db, "UPDATE learnings SET body = ?, keywords = ?, learned_at = ? WHERE id = ?", [body, keywords, learnedAt, id]);
          if (action === "unchanged") action = "updated";
        }
      } else {
        id = Number(run(db, "INSERT INTO learnings(task_id, title, body, keywords, learned_at) VALUES (?, ?, ?, ?, ?)",
          [taskId, title, body, joinKeywords(item.keywords), learnedAt]).lastInsertRowid);
        if (action === "unchanged") action = "updated";
      }
      for (const name of (item.technologies ?? []).filter(keep)) {
        const techId = resolve(db, name);
        run(db, "INSERT OR IGNORE INTO learning_tech(learning_id, tech_id) VALUES (?, ?)", [id, techId]);
        // a learning's technologies are also technologies of its task
        run(db, "INSERT OR IGNORE INTO task_tech(task_id, tech_id) VALUES (?, ?)", [taskId, techId]);
      }
      learningIds.push(id);
    }

    refreshDenormalized(db, [taskId], learningIds);
    const newTechs = all(db, "SELECT id, name FROM technologies WHERE is_new = 1").filter((r) => !before.has(r.id)).map((r) => r.name);
    return { task_id: taskId, key, action, learnings: learningIds, new_technologies: newTechs, ignored_technologies: [...ignored] };
  });
}
