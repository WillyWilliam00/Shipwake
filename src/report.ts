// `devlog report`: deterministic Markdown summary of what was recorded in a period.
import { all, get, type DB } from "./db.ts";
import { taskTechs } from "./queries.ts";

export function report(db: DB, since: Date) {
  const cutoff = since.toISOString().replace(/\.\d{3}Z$/, "Z");
  const tasks = all(db, `SELECT id, repo, ticket, title, summary, last_at, created_at < :c AS existed FROM tasks
                         WHERE created_at >= :c OR updated_at >= :c ORDER BY repo, last_at, id`, { c: cutoff })
    .map((t) => ({ ...t, existed: Boolean(t.existed), techs: taskTechs(db, t.id).map((x) => x.name as string) }));
  const learnings = all(db, `SELECT l.id, l.title, l.body, l.techs, t.repo, t.ticket FROM learnings l LEFT JOIN tasks t ON t.id = l.task_id
                             WHERE l.created_at >= ? ORDER BY l.learned_at, l.id`, [cutoff]);
  const newTechs = all(db, "SELECT name FROM technologies WHERE is_new = 1 AND created_at >= ? ORDER BY name COLLATE NOCASE", [cutoff]).map((r) => r.name as string);
  const pending = Number(get(db, "SELECT count(*) AS n FROM sources WHERE state = 'pending'")!.n);
  return { since: cutoff, tasks, learnings, new_technologies: newTechs, pending };
}

export function toMarkdown(data: ReturnType<typeof report>): string {
  const { tasks, learnings, new_technologies: newTechs } = data;
  const lines = [`# devlog report since ${data.since.slice(0, 10)}`, "",
    `${tasks.length} task(s), ${learnings.length} learning(s), ${newTechs.length} new technolog${newTechs.length === 1 ? "y" : "ies"}, ${data.pending} source(s) still in the queue.`];
  if (tasks.length) {
    lines.push("", "## Tasks");
    let repo: string | null = null;
    for (const t of tasks) {
      if (t.repo !== repo) lines.push("", `### ${(repo = t.repo)}`);
      const tech = t.techs.length ? ` (${t.techs.join(", ")})` : "";
      lines.push(`- ${t.ticket ? `${t.ticket}: ` : ""}${t.title}${tech}${t.existed ? " (updated)" : ""}`);
    }
  }
  if (learnings.length) {
    lines.push("", "## Learnings", "");
    for (const l of learnings) lines.push(`- **${l.title}**${l.techs ? ` [${l.techs}]` : ""}: ${String(l.body).split("\n")[0]}`);
  }
  if (newTechs.length) lines.push("", "## New technologies to review", "", `- ${newTechs.join(", ")}`, "", "Review with `devlog tech review` or on the Technologies page.");
  return lines.join("\n") + "\n";
}
