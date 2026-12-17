// `shipwake report`: deterministic Markdown summary of what was recorded in a period.
import { and, asc, eq, gte, lt, or, sql } from "drizzle-orm";
import type { Conn } from "../db/client.ts";
import { learnings, tasks, technologies } from "../db/schema.ts";
import { queueCounts } from "./collect.ts";
import { awaitingApproval } from "./repos.ts";
import { sourceLabel, taskSourcesOf, taskTechs } from "./tasks.ts";

export function report(conn: Conn, since: Date) {
  const cutoff = since.toISOString().replace(/\.\d{3}Z$/, "Z");
  const recorded = conn
    .select({
      id: tasks.id,
      repo: tasks.repo,
      ticket: tasks.ticket,
      title: tasks.title,
      summary: tasks.summary,
      last_at: tasks.lastAt,
      existed: sql<boolean>`${lt(tasks.createdAt, cutoff)}`.mapWith(Boolean),
    })
    .from(tasks)
    .where(or(gte(tasks.createdAt, cutoff), gte(tasks.updatedAt, cutoff)))
    .orderBy(tasks.repo, tasks.lastAt, tasks.id)
    .all()
    .map((t) => {
      const list = taskSourcesOf(conn, t.id);
      const shared = new Map(
        list.flatMap((s) => s.tasks).map((x) => [x.id, { id: x.id, ticket: x.ticket, title: x.title }]),
      );
      return {
        ...t,
        technologies: taskTechs(conn, t.id).map((x) => x.name),
        sources: list.map((s) => sourceLabel(s)),
        // other tasks recorded from the same PRs/commits (a PR closing several tickets)
        shared_with: [...shared.values()],
      };
    });
  const newLearnings = conn
    .select({
      id: learnings.id,
      title: learnings.title,
      body: learnings.body,
      techs: learnings.techs,
      repo: tasks.repo,
      ticket: tasks.ticket,
    })
    .from(learnings)
    .leftJoin(tasks, eq(tasks.id, learnings.taskId))
    .where(gte(learnings.createdAt, cutoff))
    .orderBy(learnings.learnedAt, learnings.id)
    .all()
    .map(({ techs, ...l }) => ({ ...l, technologies: techs ? techs.split(", ") : [] }));
  const newTechs = conn
    .select({ name: technologies.name })
    .from(technologies)
    .where(and(eq(technologies.isNew, true), gte(technologies.createdAt, cutoff)))
    .orderBy(asc(technologies.name))
    .all()
    .map((r) => r.name);
  return {
    since: cutoff,
    tasks: recorded,
    learnings: newLearnings,
    new_technologies: newTechs,
    pending: queueCounts(conn).pending,
    repos_awaiting_approval: awaitingApproval(conn).map((r) => ({ name: r.name, prs: r.prs, commits: r.commits })),
  };
}

export type Report = ReturnType<typeof report>;

export function toMarkdown(data: Report): string {
  const { tasks: list, learnings: learned, new_technologies: newTechs } = data;
  const lines = [
    `# Shipwake report since ${data.since.slice(0, 10)}`,
    "",
    `${list.length} task(s), ${learned.length} learning(s), ${newTechs.length} new technolog${newTechs.length === 1 ? "y" : "ies"}, ${data.pending} source(s) still in the queue.`,
  ];
  if (list.length) {
    lines.push("", "## Tasks");
    let repo: string | null = null;
    for (const t of list) {
      if (t.repo !== repo) lines.push("", `### ${(repo = t.repo)}`);
      const tech = t.technologies.length ? ` (${t.technologies.join(", ")})` : "";
      const shared = t.shared_with.length
        ? `; same ${t.sources.length === 1 ? "source" : "sources"} as ${t.shared_with.map((x) => x.ticket ?? x.title).join(", ")}`
        : "";
      const srcs = t.sources.length ? ` [${t.sources.join(", ")}${shared}]` : "";
      lines.push(`- ${t.ticket ? `${t.ticket}: ` : ""}${t.title}${tech}${t.existed ? " (updated)" : ""}${srcs}`);
    }
  }
  if (learned.length) {
    lines.push("", "## Learnings", "");
    for (const l of learned)
      lines.push(
        `- **${l.title}**${l.technologies.length ? ` [${l.technologies.join(", ")}]` : ""}: ${l.body.split("\n")[0] ?? ""}`,
      );
  }
  if (data.repos_awaiting_approval.length) {
    lines.push(
      "",
      "## New repositories awaiting approval",
      "",
      ...data.repos_awaiting_approval.map((r) => `- ${r.name}: ${r.prs} PR(s), ${r.commits} commit(s) queued`),
      "",
      "Their work is not recorded until you keep them (`shipwake repos approve OWNER/NAME`) or exclude them (`shipwake repos exclude OWNER/NAME`), or in Settings › Repositories.",
    );
  }
  if (newTechs.length) {
    lines.push(
      "",
      "## New technologies to review",
      "",
      `- ${newTechs.join(", ")}`,
      "",
      "Review with `shipwake tech review` or on the Technologies page.",
    );
  }
  return lines.join("\n") + "\n";
}
