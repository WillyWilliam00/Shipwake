// `devlog demo`: a separate database filled with invented data (src/demo-data.json), for screenshots
// and for trying devlog out. Everything in it is fictional: companies, repositories, tickets, people.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { connect, get, run } from "./db.ts";
import { add } from "./entries.ts";
import type { Entry } from "./types.ts";

const ORG = "northwind-shop";

interface DemoTask {
  days: number; repo: string; ticket: string | null; title: string; summary: string; problem: string; solution: string;
  keywords: string[]; technologies: Entry["technologies"]; learnings: Entry["learnings"];
  prs: { number: number; additions: number; deletions: number }[]; commits: { sha: string; branch: string; message: string }[];
}

const isoAt = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");

export function buildDemo(path: string) {
  for (const p of [path, `${path}-wal`, `${path}-shm`]) if (existsSync(p)) rmSync(p);
  const db = connect(path);
  const tasks: DemoTask[] = JSON.parse(readFileSync(join(import.meta.dirname, "demo-data.json"), "utf8"));
  const now = new Date();
  now.setUTCHours(15, 30, 0, 0);
  for (const t of tasks) {
    const repo = t.repo === "dotfiles" ? "alex-rivera/dotfiles" : `${ORG}/${t.repo}`;
    const when = new Date(now.valueOf() - t.days * 86400_000);
    const sources: Entry["sources"] = [
      ...t.prs.map((pr, i) => ({
        repo, kind: "pr" as const, ref: String(pr.number), branch: "develop", title: t.title, url: `https://github.com/${repo}/pull/${pr.number}`,
        merged_at: isoAt(new Date(when.valueOf() - (t.prs.length - 1 - i) * 6 * 3600_000)), additions: pr.additions, deletions: pr.deletions,
      })),
      ...t.commits.map((c) => ({
        repo, kind: "commit" as const, ref: c.sha, branch: c.branch, title: c.message, url: `https://github.com/${repo}/commit/${c.sha}`, merged_at: isoAt(when),
      })),
    ];
    add(db, {
      task: { repo, ticket: t.ticket, title: t.title, summary: t.summary, problem: t.problem, solution: t.solution, keywords: t.keywords },
      sources, technologies: t.technologies, learnings: t.learnings,
    });
  }
  // like a real install: a couple of queued sources and a few technologies left to review
  for (const [repo, num, title] of [["storefront", 514, "Add gift wrapping option to checkout"], ["payments-api", 233, "Bump undici to 6.21"]] as const) {
    run(db, "INSERT INTO sources(repo, kind, ref, url, title, merged_at, branch) VALUES (?, 'pr', ?, ?, ?, ?, 'develop')",
      [`${ORG}/${repo}`, String(num), `https://github.com/${ORG}/${repo}/pull/${num}`, title, isoAt(now)]);
  }
  run(db, "UPDATE technologies SET is_new = 0 WHERE name NOT IN ('pino', 'ISML', 'zsh')");
  const n = Number(get(db, "SELECT count(*) AS n FROM tasks")!.n);
  db.close();
  return { db: path, tasks: n };
}
