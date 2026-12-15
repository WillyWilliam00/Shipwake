// `devlog report`: deterministic Markdown summary of what was recorded in a period.
import { all, type DB } from "./db.ts";
import { queueCounts } from "./collect.ts";
import { sourceLabel, taskSources, taskTechs } from "./queries.ts";
import { awaitingApproval } from "./repos.ts";

export function report(db: DB, since: Date) {
  const cutoff = since.toISOString().replace(/\.\d{3}Z$/, "Z");
  const tasks = all(db, `SELECT id, repo, ticket, title, summary, last_at, created_at < :c AS existed FROM tasks
                         WHERE created_at >= :c OR updated_at >= :c ORDER BY repo, last_at, id`, { c: cutoff })
    .map((t) => {
      const sources = taskSources(db, t.id);
      return {
        ...t, existed: Boolean(t.existed), techs: taskTechs(db, t.id).map((x) => x.name as string),
        sources: sources.map((s) => sourceLabel(s)),
        // other tasks recorded from the same PRs/commits (a PR closing several tickets)
        shared_with: [...new Map(sources.flatMap((s) => s.tasks).map((x: any) => [x.id, { id: x.id as number, ticket: x.ticket as string | null, title: x.title as string }])).values()],
      };
    });
  const learnings = all(db, `SELECT l.id, l.title, l.body, l.techs, t.repo, t.ticket FROM learnings l LEFT JOIN tasks t ON t.id = l.task_id
                             WHERE l.created_at >= ? ORDER BY l.learned_at, l.id`, [cutoff]);
  const newTechs = all(db, "SELECT name FROM technologies WHERE is_new = 1 AND created_at >= ? ORDER BY name COLLATE NOCASE", [cutoff]).map((r) => r.name as string);
  const pending = queueCounts(db).pending;
  const repos = awaitingApproval(db).map((r) => ({ name: r.name, prs: r.prs, commits: r.commits }));
  return { since: cutoff, tasks, learnings, new_technologies: newTechs, pending, repos_awaiting_approval: repos };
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
      const shared = t.shared_with.length ? `; same ${t.sources.length === 1 ? "source" : "sources"} as ${t.shared_with.map((x: { ticket: string | null; title: string }) => x.ticket ?? x.title).join(", ")}` : "";
      lines.push(`- ${t.ticket ? `${t.ticket}: ` : ""}${t.title}${tech}${t.existed ? " (updated)" : ""}${t.sources.length ? ` [${t.sources.join(", ")}${shared}]` : ""}`);
    }
  }
  if (learnings.length) {
    lines.push("", "## Learnings", "");
    for (const l of learnings) lines.push(`- **${l.title}**${l.techs ? ` [${l.techs}]` : ""}: ${String(l.body).split("\n")[0]}`);
  }
  if (data.repos_awaiting_approval.length) {
    lines.push("", "## New repositories awaiting approval", "",
      ...data.repos_awaiting_approval.map((r) => `- ${r.name}: ${r.prs} PR(s), ${r.commits} commit(s) queued`),
      "", "Their work is not recorded until you keep them (`devlog repos approve OWNER/NAME`) or exclude them (`devlog repos exclude OWNER/NAME`), or in Settings › Repositories.");
  }
  if (newTechs.length) lines.push("", "## New technologies to review", "", `- ${newTechs.join(", ")}`, "", "Review with `devlog tech review` or on the Technologies page.");
  return lines.join("\n") + "\n";
}
