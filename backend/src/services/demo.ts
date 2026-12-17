// `shipwake demo`: a separate database filled with invented data (demo-data.json), for screenshots and for trying
// Shipwake out: a year of work, so that the profile looks real. Everything in it is fictional: companies,
// repositories, tickets, people.
import { existsSync, readFileSync, rmSync } from "node:fs";
import type { Entry } from "@shipwake/shared";
import { and, count, eq, notInArray } from "drizzle-orm";
import { closeDb, openDb } from "../db/client.ts";
import { repos, sources, tasks, technologies } from "../db/schema.ts";
import { DEMO_DATA } from "../system/paths.ts";
import { add } from "./entries.ts";
import { merge } from "./techs.ts";

const ORG = "northwind-shop";

interface DemoTask {
  days: number;
  repo: string;
  ticket: string | null;
  title: string;
  summary: string;
  problem: string;
  solution: string;
  keywords: string[];
  technologies: Entry["technologies"];
  learnings: Entry["learnings"];
  prs: { number: number; additions: number; deletions: number }[];
  /** Commits are dated `offset_days` before the task's day (default 0). */
  commits: { sha: string; branch: string; message: string; offset_days?: number }[];
}

const isoAt = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z");

/** (Re)build the demo database at `path`. */
export function buildDemo(path: string): { db: string; tasks: number } {
  for (const p of [path, `${path}-wal`, `${path}-shm`]) if (existsSync(p)) rmSync(p);
  const db = openDb(path);
  try {
    const demo = JSON.parse(readFileSync(DEMO_DATA, "utf8")) as DemoTask[];
    const now = new Date();
    now.setUTCHours(15, 30, 0, 0);
    for (const t of demo) {
      const repo = t.repo === "dotfiles" ? "alex-rivera/dotfiles" : `${ORG}/${t.repo}`;
      const when = new Date(now.valueOf() - t.days * 86400_000);
      add(db, {
        task: {
          repo,
          ticket: t.ticket,
          title: t.title,
          summary: t.summary,
          problem: t.problem,
          solution: t.solution,
          keywords: t.keywords,
        },
        sources: [
          ...t.prs.map((pr, i) => ({
            repo,
            kind: "pr" as const,
            ref: String(pr.number),
            branch: "develop",
            title: t.title,
            url: `https://github.com/${repo}/pull/${pr.number}`,
            merged_at: isoAt(new Date(when.valueOf() - (t.prs.length - 1 - i) * 6 * 3600_000)),
            additions: pr.additions,
            deletions: pr.deletions,
          })),
          ...t.commits.map((c) => ({
            repo,
            kind: "commit" as const,
            ref: c.sha,
            branch: c.branch,
            title: c.message,
            url: `https://github.com/${repo}/commit/${c.sha}`,
            merged_at: isoAt(new Date(when.valueOf() - (c.offset_days ?? 0) * 86400_000)),
          })),
        ],
        technologies: t.technologies,
        learnings: t.learnings,
      });
    }
    // one PR closing two tickets: NW-484 shares PR #512 with NW-482 (one task per ticket, same source)
    const shared = db
      .select()
      .from(sources)
      .where(and(eq(sources.repo, `${ORG}/storefront`), eq(sources.kind, "pr"), eq(sources.ref, "512")))
      .get();
    if (shared) {
      add(db, {
        task: {
          repo: `${ORG}/storefront`,
          ticket: "NW-484",
          title: "Keep the promotion badge on cart lines after login",
          summary:
            "The same pull request as NW-482 also fixed the promotion badge that disappeared from cart lines once the guest basket was merged after login.",
          problem:
            "After login the cart showed the discounted price without the promotion badge, because the merged line items lost their price adjustments' callout messages.",
          solution:
            "The basket merge now copies the price adjustments' callout messages with the line items, so the badge template finds them again.",
          keywords: ["promotion callout", "badge missing", "basket merge"],
        },
        sources: [
          {
            repo: shared.repo,
            kind: "pr",
            ref: "512",
            url: shared.url,
            title: shared.title,
            merged_at: shared.mergedAt,
            branch: shared.branch,
            additions: shared.additions,
            deletions: shared.deletions,
          },
        ],
        technologies: [{ name: "SFRA", kind: "framework", parent: "Salesforce Commerce Cloud" }],
      });
    }
    // a repository found by the last collect that the owner has not approved yet
    const fresh = `${ORG}/admin-tools`;
    db.insert(repos).values({ name: fresh, state: "pending-approval" }).run();
    const queued = [
      ["pr", "12", "Bulk export of order notes"],
      ["pr", "14", "Fix CSV encoding for accented names"],
      ["pr", "15", "Add dry-run to the price import"],
      ["commit", "9f3c2a1e5b7d4c6a8e0f1a2b3c4d5e6f7a8b9c0d", "Bump the Node image"],
    ] as const;
    for (const [kind, ref, title] of queued) {
      const url = `https://github.com/${fresh}/${kind === "pr" ? "pull" : "commit"}/${ref}`;
      db.insert(sources)
        .values({ repo: fresh, kind, ref, url, title, mergedAt: isoAt(now), branch: "main" })
        .run();
    }
    // like a real install: a couple of queued sources and a few technologies left to review
    const pending = [
      ["storefront", 514, "Add gift wrapping option to checkout"],
      ["payments-api", 233, "Bump undici to 6.21"],
    ] as const;
    for (const [repo, num, title] of pending) {
      const url = `https://github.com/${ORG}/${repo}/pull/${num}`;
      db.insert(sources)
        .values({
          repo: `${ORG}/${repo}`,
          kind: "pr",
          ref: String(num),
          url,
          title,
          mergedAt: isoAt(now),
          branch: "develop",
        })
        .run();
    }
    // the owner merged the short name into the full one (Shipwake has no built-in aliases), and reviewed the rest
    merge(db, "SFCC", "Salesforce Commerce Cloud");
    db.update(technologies)
      .set({ isNew: false })
      .where(notInArray(technologies.name, ["pino", "ISML", "zsh"]))
      .run();
    const n = db.select({ n: count() }).from(tasks).get()?.n ?? 0;
    return { db: path, tasks: n };
  } finally {
    closeDb(db);
  }
}
