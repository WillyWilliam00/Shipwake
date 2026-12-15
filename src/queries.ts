// Read-only queries shared by the CLI and the web API.
import { all, get, type DB, type Row } from "./db.ts";

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");
const splitKeywords = (s: string) => (s ? s.split(", ").filter(Boolean) : []);

export const taskTechs = (db: DB, taskId: number) =>
  all(db, "SELECT t.id, t.name, t.kind FROM task_tech x JOIN technologies t ON t.id = x.tech_id WHERE x.task_id = ? ORDER BY t.name COLLATE NOCASE", [taskId]);

/** Sources of a task, each with the other tasks it also belongs to (a PR closing several tickets). */
export function taskSources(db: DB, taskId: number) {
  return all(db, `SELECT s.id, s.kind, s.repo, s.ref, s.branch, s.url, s.title, s.merged_at, s.additions, s.deletions
                  FROM task_sources x JOIN sources s ON s.id = x.source_id WHERE x.task_id = ? ORDER BY s.merged_at, s.id`, [taskId])
    .map((s) => ({ ...s, tasks: sourceTasks(db, s.id, taskId) }));
}

/** Tasks a source belongs to, except `exceptTask`. */
export const sourceTasks = (db: DB, sourceId: number, exceptTask = 0) =>
  all(db, `SELECT t.id, t.repo, t.ticket, t.title FROM task_sources x JOIN tasks t ON t.id = x.task_id
           WHERE x.source_id = ? AND t.id != ? ORDER BY t.ticket, t.id`, [sourceId, exceptTask]);

/** "acme/shop#12" for a PR, "acme/shop@1a2b3c4" for a commit. */
export const sourceLabel = (s: { kind: string; repo: string; ref: string }) => (s.kind === "pr" ? `${s.repo}#${s.ref}` : `${s.repo}@${String(s.ref).slice(0, 7)}`);

/** Tasks that share at least one source with `taskId`. */
export const relatedTasks = (db: DB, taskId: number) =>
  all(db, `SELECT DISTINCT t.id, t.repo, t.ticket, t.title FROM task_sources a JOIN task_sources b ON b.source_id = a.source_id AND b.task_id != a.task_id
           JOIN tasks t ON t.id = b.task_id WHERE a.task_id = ? ORDER BY t.ticket, t.id`, [taskId]);

/** Tasks of the `weeks` weeks before `before`, grouped by ISO week (Monday) then repo, newest first. */
export function recent(db: DB, { weeks = 8, before }: { weeks?: number; before?: string } = {}) {
  const end = before ? new Date(before) : new Date(Date.now() + 86400_000);
  const start = new Date(end.valueOf() - weeks * 7 * 86400_000);
  const rows = all(db, `
    SELECT t.id, t.repo, t.ticket, t.title, t.summary, t.first_at, t.last_at,
           (SELECT count(*) FROM learnings l WHERE l.task_id = t.id) AS learnings
    FROM tasks t WHERE coalesce(t.last_at, t.created_at) >= ? AND coalesce(t.last_at, t.created_at) < ?
    ORDER BY coalesce(t.last_at, t.created_at) DESC`, [iso(start), iso(end)]);
  const byWeek = new Map<string, Map<string, Row[]>>();
  for (const r of rows) {
    r.techs = taskTechs(db, r.id);
    const when = new Date(r.last_at ?? end);
    const monday = new Date(Date.UTC(when.getUTCFullYear(), when.getUTCMonth(), when.getUTCDate() - ((when.getUTCDay() + 6) % 7)));
    const week = monday.toISOString().slice(0, 10);
    if (!byWeek.has(week)) byWeek.set(week, new Map());
    const repos = byWeek.get(week)!;
    if (!repos.has(r.repo)) repos.set(r.repo, []);
    repos.get(r.repo)!.push(r);
  }
  const older = get(db, "SELECT max(coalesce(last_at, created_at)) AS d FROM tasks WHERE coalesce(last_at, created_at) < ?", [iso(start)]);
  return {
    weeks: [...byWeek].map(([week, repos]) => ({ week, repos: [...repos].map(([repo, tasks]) => ({ repo, tasks })) })),
    next_before: older?.d ? iso(start) : null,
  };
}

export function stats(db: DB) {
  const one = (sql: string) => Number(Object.values(get(db, sql) ?? { n: 0 })[0]);
  return {
    tasks: one("SELECT count(*) FROM tasks"),
    learnings: one("SELECT count(*) FROM learnings"),
    technologies: one("SELECT count(*) FROM technologies"),
    new_technologies: one("SELECT count(*) FROM technologies WHERE is_new = 1"),
    repos: one("SELECT count(DISTINCT repo) FROM tasks"),
    pending: one(`SELECT count(*) FROM sources s JOIN repos r ON r.name = s.repo WHERE s.state = 'pending' AND r.state = 'approved'`),
  };
}

export function learningsWhere(db: DB, where: string, params: Record<string, any>) {
  return all(db, `
    SELECT l.id, l.task_id, l.title, l.body, l.keywords, l.learned_at, t.title AS task_title, t.repo, t.ticket
    FROM learnings l LEFT JOIN tasks t ON t.id = l.task_id WHERE ${where} ORDER BY l.learned_at DESC`, params)
    .map((l) => ({
      ...l,
      keywords: splitKeywords(l.keywords),
      techs: all(db, "SELECT t.id, t.name FROM learning_tech x JOIN technologies t ON t.id = x.tech_id WHERE x.learning_id = ? ORDER BY t.name COLLATE NOCASE", [l.id]),
    }));
}

export function task(db: DB, id: number) {
  const row = get(db, "SELECT * FROM tasks WHERE id = ?", [id]);
  if (!row) return null;
  return {
    ...row,
    keywords: splitKeywords(row.keywords),
    techs: taskTechs(db, id),
    sources: taskSources(db, id),
    related: relatedTasks(db, id),
    learnings: learningsWhere(db, "l.task_id = :id", { id }),
  };
}

export function tech(db: DB, id: number, year?: number) {
  const row = get(db, "SELECT t.*, p.name AS parent FROM technologies t LEFT JOIN technologies p ON p.id = t.parent_id WHERE t.id = ?", [id]);
  if (!row) return null;
  const params: Record<string, any> = year ? { tech: id, year: String(year) } : { tech: id };
  const byYear = (col: string) => (year ? `AND substr(coalesce(${col}, ''), 1, 4) = :year` : "");
  return {
    ...row,
    is_new: Boolean(row.is_new),
    aliases: all(db, "SELECT alias FROM tech_aliases WHERE tech_id = ? AND alias != ? ORDER BY alias COLLATE NOCASE", [id, row.name]).map((r) => r.alias),
    children: all(db, "SELECT id, name FROM technologies WHERE parent_id = ? ORDER BY name COLLATE NOCASE", [id]),
    // over every year, whatever `year` filters below (the "Not a technology" confirmation says how many lose it)
    counts: {
      tasks: Number(get(db, "SELECT count(*) AS n FROM task_tech WHERE tech_id = ?", [id])!.n),
      learnings: Number(get(db, "SELECT count(*) AS n FROM learning_tech WHERE tech_id = ?", [id])!.n),
    },
    learnings: learningsWhere(db, `l.id IN (SELECT learning_id FROM learning_tech WHERE tech_id = :tech) ${byYear("l.learned_at")}`, params),
    tasks: all(db, `SELECT t.id, t.repo, t.ticket, t.title, t.summary, t.last_at FROM tasks t
                    WHERE t.id IN (SELECT task_id FROM task_tech WHERE tech_id = :tech) ${byYear("t.last_at")}
                    ORDER BY t.last_at DESC`, params),
    years: all(db, `SELECT DISTINCT substr(t.last_at, 1, 4) AS y FROM tasks t JOIN task_tech x ON x.task_id = t.id
                    WHERE x.tech_id = ? AND t.last_at IS NOT NULL ORDER BY y DESC`, [id]).map((r) => Number(r.y)),
    year: year ?? null,
  };
}

/** GitHub link of a source; recorded sources normally carry one, older rows may not. */
export const sourceUrl = (s: { kind: string; repo: string; ref: string; url?: string | null }) =>
  s.url || `https://github.com/${s.repo}/${s.kind === "pr" ? "pull" : "commit"}/${s.ref}`;

const originSources = (db: DB, taskId: number) =>
  all(db, `SELECT s.id, s.kind, s.repo, s.ref, s.url, s.title, s.merged_at FROM task_sources x JOIN sources s ON s.id = x.source_id
           WHERE x.task_id = ? ORDER BY s.merged_at, s.id`, [taskId])
    .map((s) => ({ ...s, label: sourceLabel(s as any), url: sourceUrl(s as any) }));

/**
 * "Where from?": the records that brought a technology in. Its tasks (newest first) and learnings,
 * each with the PRs and commits behind it; a learning's sources are those of its task.
 */
export function techOrigins(db: DB, id: number) {
  const row = get(db, "SELECT id, name, kind, is_new FROM technologies WHERE id = ?", [id]);
  if (!row) return null;
  return {
    id: row.id, name: row.name, kind: row.kind, is_new: Boolean(row.is_new),
    tasks: all(db, `SELECT t.id, t.repo, t.ticket, t.title, coalesce(t.last_at, t.created_at) AS date FROM task_tech x JOIN tasks t ON t.id = x.task_id
                    WHERE x.tech_id = ? ORDER BY date DESC, t.id DESC`, [id])
      .map((t) => ({ ...t, sources: originSources(db, t.id) })),
    learnings: all(db, `SELECT l.id, l.title, l.task_id, l.learned_at AS date, t.title AS task_title, t.repo, t.ticket
                        FROM learning_tech x JOIN learnings l ON l.id = x.learning_id LEFT JOIN tasks t ON t.id = l.task_id
                        WHERE x.tech_id = ? ORDER BY l.learned_at DESC, l.id DESC`, [id])
      .map((l) => ({ ...l, sources: l.task_id ? originSources(db, l.task_id) : [] })),
  };
}
