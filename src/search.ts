// Full-text search over tasks and learnings: FTS5, bm25 ranking, alias-expanded technology names.
import { all, type DB } from "./db.ts";
import { taskSources } from "./queries.ts";
import { expansions, normalize } from "./techs.ts";
import type { SearchResult } from "./types.ts";

// Snippet highlight markers (control characters, never in real text). The CLI turns them into
// **bold**; the web UI escapes the text and turns them into <mark>.
export const HL_START = "\x02";
export const HL_END = "\x03";

const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
// what the unicode61 tokenizer will see: alphanumeric runs
const tokens = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");

/**
 * Free text -> FTS5 expression. Words are ANDed and prefix-matched (live search). Runs of up to three
 * words naming a known technology become an OR of all its names, so "SFCC" also finds "Demandware".
 */
export function buildQuery(db: DB, query: string): string | null {
  const words = query.match(/[\p{L}\p{N}#+.\-_]+/gu) ?? [];
  const parts: string[] = [];
  for (let i = 0; i < words.length;) {
    let matched = false;
    for (const n of [3, 2, 1]) {
      if (i + n > words.length) continue;
      const chunk = words.slice(i, i + n).join(" ");
      const names = normalize(chunk) ? expansions(db, chunk) : [];
      if (names.length) {
        parts.push(`(${names.map(tokens).filter(Boolean).map(quote).join(" OR ")})`);
        i += n;
        matched = true;
        break;
      }
    }
    if (!matched) {
      const tok = tokens(words[i]);
      if (tok) parts.push(`${quote(tok)}*`);
      i++;
    }
  }
  return parts.length ? parts.join(" AND ") : null;
}

/** Prefer a snippet from the prose columns when they match; fall back to the start of the first one (the summary or body). */
function bestSnippet(table: string, columns: number[]): string {
  const snip = (col: number) => `snippet(${table}, ${col}, :a, :b, '…', 24)`;
  return `CASE ${columns.map((c) => `WHEN instr(${snip(c)}, :a) THEN ${snip(c)}`).join(" ")} ELSE ${snip(columns[0])} END`;
}

export function search(db: DB, query: string, { limit = 30, techId }: { limit?: number; techId?: number } = {}): SearchResult[] {
  const expr = buildQuery(db, query);
  if (!expr) return [];
  const byTechTask = techId ? "AND t.id IN (SELECT task_id FROM task_tech WHERE tech_id = :tech)" : "";
  const byTechLearning = techId ? "AND l.id IN (SELECT learning_id FROM learning_tech WHERE tech_id = :tech)" : "";
  const rows = all(db, `
    SELECT 'task' AS type, t.id, t.title, t.repo, t.ticket, t.last_at AS date, t.techs,
           ${bestSnippet("tasks_fts", [1, 2, 3])} AS snippet,
           bm25(tasks_fts, 8.0, 3.0, 2.0, 2.0, 4.0, 4.0, 1.0, 6.0) AS score, NULL AS task_id
    FROM tasks_fts JOIN tasks t ON t.id = tasks_fts.rowid
    WHERE tasks_fts MATCH :q ${byTechTask}
    UNION ALL
    SELECT 'learning', l.id, l.title, t.repo, t.ticket, l.learned_at, l.techs,
           ${bestSnippet("learnings_fts", [1])},
           bm25(learnings_fts, 8.0, 3.0, 4.0, 4.0) * 1.2, l.task_id
    FROM learnings_fts JOIN learnings l ON l.id = learnings_fts.rowid LEFT JOIN tasks t ON t.id = l.task_id
    WHERE learnings_fts MATCH :q ${byTechLearning}
    ORDER BY score LIMIT :limit`,
    { q: expr, a: HL_START, b: HL_END, limit, ...(techId ? { tech: techId } : {}) });
  return rows.map((r) => {
    const taskId = r.type === "task" ? r.id : r.task_id;
    const sources = taskId ? taskSources(db, taskId).map((s) => ({ kind: s.kind, repo: s.repo, ref: s.ref, url: s.url, tasks: s.tasks.map((x: any) => ({ id: x.id, ticket: x.ticket, title: x.title })) })) : [];
    return { ...r, sources } as SearchResult;
  });
}
