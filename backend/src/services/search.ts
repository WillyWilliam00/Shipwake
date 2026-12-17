// Full-text search over tasks and learnings: FTS5, bm25 ranking, alias-expanded technology names.
import type { SearchResult } from "@shipwake/shared";
import { sql } from "drizzle-orm";
import type { Conn } from "../db/client.ts";
import { expansions, normalize } from "./techs.ts";
import { taskSourcesOf } from "./tasks.ts";

// Snippet highlight markers (control characters, never in real text). The CLI turns them into **bold**; the web UI
// escapes the text and turns them into <mark>.
export const HL_START = "\x02";
export const HL_END = "\x03";

const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
// what the unicode61 tokenizer will see: alphanumeric runs
const tokens = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");

/**
 * Free text -> FTS5 expression. Words are ANDed and prefix-matched (live search). Runs of up to three words naming a
 * known technology become an OR of all its names, so "SFCC" also finds "Demandware".
 */
function buildQuery(conn: Conn, query: string): string | null {
  const words = query.match(/[\p{L}\p{N}#+.\-_]+/gu) ?? [];
  const parts: string[] = [];
  for (let i = 0; i < words.length;) {
    let matched = false;
    for (const n of [3, 2, 1]) {
      if (i + n > words.length) continue;
      const chunk = words.slice(i, i + n).join(" ");
      const names = normalize(chunk) ? expansions(conn, chunk) : [];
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

/** Prefer a snippet from the prose columns that match; fall back to the start of the first one (summary or body). */
function bestSnippet(table: "tasks_fts" | "learnings_fts", columns: number[]) {
  const snip = (col: number) =>
    sql`snippet(${sql.raw(table)}, ${sql.raw(String(col))}, ${HL_START}, ${HL_END}, '…', 24)`;
  return sql.join(
    [
      sql`CASE`,
      ...columns.map((c) => sql`WHEN instr(${snip(c)}, ${HL_START}) THEN ${snip(c)}`),
      sql`ELSE ${snip(columns[0])} END`,
    ],
    sql` `,
  );
}

type Row = Omit<SearchResult, "sources" | "technologies"> & { techs: string };

/** Tasks and learnings matching `query`, best first; `techId` keeps those tagged with one technology. */
export function search(
  conn: Conn,
  query: string,
  { limit = 30, techId }: { limit?: number; techId?: number } = {},
): SearchResult[] {
  const expr = buildQuery(conn, query);
  if (!expr) return [];
  const byTechTask = techId ? sql`AND t.id IN (SELECT task_id FROM task_tech WHERE tech_id = ${techId})` : sql``;
  const byTechLearning = techId
    ? sql`AND l.id IN (SELECT learning_id FROM learning_tech WHERE tech_id = ${techId})`
    : sql``;
  const rows = conn.all<Row>(sql`
    SELECT 'task' AS type, t.id, t.title, t.repo, t.ticket, t.last_at AS date, t.techs,
           ${bestSnippet("tasks_fts", [1, 2, 3])} AS snippet,
           bm25(tasks_fts, 8.0, 3.0, 2.0, 2.0, 4.0, 4.0, 1.0, 6.0) AS score, NULL AS task_id
    FROM tasks_fts JOIN tasks t ON t.id = tasks_fts.rowid
    WHERE tasks_fts MATCH ${expr} ${byTechTask}
    UNION ALL
    SELECT 'learning', l.id, l.title, t.repo, t.ticket, l.learned_at, l.techs,
           ${bestSnippet("learnings_fts", [1])},
           bm25(learnings_fts, 8.0, 3.0, 4.0, 4.0) * 1.2, l.task_id
    FROM learnings_fts JOIN learnings l ON l.id = learnings_fts.rowid LEFT JOIN tasks t ON t.id = l.task_id
    WHERE learnings_fts MATCH ${expr} ${byTechLearning}
    ORDER BY score LIMIT ${limit}`);
  return rows.map((r) => {
    const taskId = r.type === "task" ? r.id : r.task_id;
    const sources = taskId
      ? taskSourcesOf(conn, taskId).map((s) => ({
          kind: s.kind,
          repo: s.repo,
          ref: s.ref,
          url: s.url,
          tasks: s.tasks.map((x) => ({ id: x.id, ticket: x.ticket, title: x.title })),
        }))
      : [];
    const { techs, ...rest } = r;
    return { ...rest, technologies: techs ? techs.split(", ") : [], sources };
  });
}
