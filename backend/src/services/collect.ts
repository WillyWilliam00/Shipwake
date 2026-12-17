// `shipwake collect`: find merged PRs and central-branch commits on GitHub and queue them; the queue the agent reads.
import { FIRST_COLLECT_DAYS, firstCollect, type CollectResult, type Config, type QueueCounts } from "@shipwake/shared";
import { and, count, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Conn } from "../db/client.ts";
import { collectRuns, meta, repos, sources } from "../db/schema.ts";
import { day, discover } from "../github/discover.ts";
import { GhError, type Gh } from "../github/gh.ts";
import { nowIso } from "./entries.ts";
import { invalid } from "./errors.ts";
import { seen, sourceApproved, syncRepos } from "./repos.ts";

/** "1d", "2w", "6m", "1y" or an ISO date. */
export function parseSince(value?: string | null, defaultDays = 30): Date {
  const now = Date.now();
  if (!value) return new Date(now - defaultDays * 86400_000);
  const m = /^(\d+)\s*([hdwmy])$/.exec(value.trim().toLowerCase());
  if (m) {
    const unit = { h: 1 / 24, d: 1, w: 7, m: 30, y: 365 }[m[2] as "h" | "d" | "w" | "m" | "y"];
    return new Date(now - Number(m[1]) * unit * 86400_000);
  }
  const d = new Date(value);
  if (Number.isNaN(d.valueOf()))
    throw invalid(`invalid --since ${JSON.stringify(value)}: use 1d, 2w, 6m, 1y or a date`);
  return d;
}

const prListSchema = z.array(
  z.object({
    number: z.number(),
    title: z.string().nullish(),
    url: z.string().nullish(),
    mergedAt: z.string().nullish(),
    baseRefName: z.string().nullish(),
    additions: z.number().nullish(),
    deletions: z.number().nullish(),
    mergeCommit: z.object({ oid: z.string() }).nullish(),
  }),
);
const shasSchema = z.array(z.object({ sha: z.string() }));
const branchesSchema = z.array(z.object({ name: z.string() }));
const commitsSchema = z.array(
  z.object({
    sha: z.string(),
    html_url: z.string().nullish(),
    commit: z
      .object({ message: z.string().nullish(), committer: z.object({ date: z.string().nullish() }).nullish() })
      .nullish(),
  }),
);
const pullsSchema = z.array(
  z.object({
    number: z.number().optional(),
    merged_at: z.string().nullish(),
    user: z.object({ login: z.string() }).nullish(),
  }),
);

/**
 * Why a central-branch commit by the user is not a direct commit, or null if it is one. Only the user's own PRs and
 * their truly direct commits are recorded: a commit that reached the branch inside a merged PR is work of that PR,
 * so it is the user's PR (already queued) or someone else's (e.g. a release back-merge), which is not queued.
 */
function commitExclusion(gh: Gh, repo: string, user: string, sha: string, isPrCommit: (sha: string) => boolean) {
  if (isPrCommit(sha)) return "commit of one of your PRs";
  // commits rebased in from a PR get new SHAs: ask GitHub which merged PRs contain them
  const merged = pullsSchema.parse(gh(["api", `repos/${repo}/commits/${sha}/pulls`])).filter((p) => p.merged_at);
  if (merged.some((p) => (p.user?.login ?? "").toLowerCase() === user.toLowerCase()))
    return "commit of one of your PRs";
  const other = merged[0];
  if (other) {
    return `reached the branch through PR #${other.number ?? "?"} by ${other.user?.login ?? "someone else"}, not a direct commit`;
  }
  return null;
}

type QueuedSource = typeof sources.$inferInsert;

const queueSource = (conn: Conn, s: QueuedSource) =>
  conn.insert(sources).values(s).onConflictDoNothing().run().changes > 0;

/** Queue one repo's merged PRs by the user and their direct commits/merges on central branches. Idempotent. */
function collectRepo(gh: Gh, conn: Conn, cfg: Config, repo: string, since: Date) {
  const user = cfg.github_user;
  const prs = prListSchema.parse(
    gh([
      "pr",
      "list",
      "-R",
      repo,
      "--author",
      user,
      "--state",
      "merged",
      "--limit",
      "1000",
      "--search",
      `merged:>=${day(since)}`,
      "--json",
      "number,title,url,mergedAt,baseRefName,additions,deletions,mergeCommit",
    ]),
  );
  // Not `--json commits`: its nested authors connection times 100 PRs per page exceeds GitHub's GraphQL node limit
  // (500,000). PR commit SHAs come from REST, fetched only once a branch commit needs checking.
  let prShas: Set<string> | null = null;
  const isPrCommit = (sha: string) => {
    if (!prShas) {
      const shas = new Set(prs.flatMap((pr) => (pr.mergeCommit ? [pr.mergeCommit.oid] : [])));
      for (const pr of prs) {
        const list = shasSchema.parse(
          gh(["api", `repos/${repo}/pulls/${pr.number}/commits?per_page=100`, "--paginate"]),
        );
        for (const c of list) shas.add(c.sha);
      }
      prShas = shas;
    }
    return prShas.has(sha);
  };
  const branches = new Set(
    branchesSchema.parse(gh(["api", `repos/${repo}/branches?per_page=100`, "--paginate"])).map((b) => b.name),
  );
  const commits = new Map<string, QueuedSource>();
  // Pending commit sources from an earlier collect that the rules below now exclude: skipped, not deleted.
  const excluded = new Map<number, string>();
  const checked = new Set<string>();
  const existing = (sha: string) =>
    conn
      .select({ id: sources.id, state: sources.state })
      .from(sources)
      .where(and(eq(sources.repo, repo), eq(sources.kind, "commit"), eq(sources.ref, sha)))
      .get();
  for (const branch of cfg.branches.filter((b) => branches.has(b))) {
    const list = commitsSchema.parse(
      gh([
        "api",
        `repos/${repo}/commits?sha=${encodeURIComponent(branch)}&author=${encodeURIComponent(user)}&since=${since.toISOString()}&per_page=100`,
        "--paginate",
      ]),
    );
    for (const c of list) {
      if (checked.has(c.sha)) continue;
      checked.add(c.sha);
      const message = c.commit?.message ?? "";
      if (message.startsWith("Merge pull request #")) continue; // a PR merge belongs to that PR
      const old = existing(c.sha);
      if (old && old.state !== "pending") continue; // recorded or skipped: never touched again
      const reason = commitExclusion(gh, repo, user, c.sha, isPrCommit);
      if (reason) {
        if (old) excluded.set(old.id, reason);
        continue;
      }
      if (old) continue;
      commits.set(c.sha, {
        repo,
        kind: "commit",
        ref: c.sha,
        branch,
        url: c.html_url ?? null,
        title: (message.split("\n")[0] ?? "").slice(0, 200),
        mergedAt: c.commit?.committer?.date ?? null,
      });
    }
  }
  // queued by an earlier collect (perhaps with a longer --since) and not listed above: check them too
  const pendingCommits = conn
    .select({ id: sources.id, ref: sources.ref })
    .from(sources)
    .where(and(eq(sources.repo, repo), eq(sources.kind, "commit"), eq(sources.state, "pending")))
    .all();
  for (const row of pendingCommits) {
    if (checked.has(row.ref)) continue;
    const reason = commitExclusion(gh, repo, user, row.ref, isPrCommit);
    if (reason) excluded.set(row.id, reason);
  }
  return conn.transaction((tx) => {
    let newPrs = 0;
    let newCommits = 0;
    for (const pr of prs) {
      const added = queueSource(tx, {
        repo,
        kind: "pr",
        ref: String(pr.number),
        branch: pr.baseRefName ?? null,
        url: pr.url ?? null,
        title: pr.title ?? null,
        mergedAt: pr.mergedAt ?? null,
        additions: pr.additions ?? null,
        deletions: pr.deletions ?? null,
      });
      if (added) newPrs++;
    }
    for (const c of commits.values()) if (queueSource(tx, c)) newCommits++;
    let skipped = 0;
    for (const [id, note] of excluded) {
      const r = tx
        .update(sources)
        .set({ state: "skipped", note })
        .where(and(eq(sources.id, id), eq(sources.state, "pending")))
        .run();
      skipped += Number(r.changes);
    }
    return { prs: newPrs, commits: newCommits, skipped };
  });
}

export type CollectProgress = (
  repo: string,
  added: { prs: number; commits: number; skipped: number; awaiting_approval: boolean },
) => void;

type RunUpdate = Partial<typeof collectRuns.$inferInsert>;

/** Record a collection in collect_runs (its progress is what GET /api/activity shows). Older running ones were interrupted. */
function startRun(conn: Conn, since: Date, firstCollectDays: number | null): (set: RunUpdate) => void {
  conn
    .update(collectRuns)
    .set({ status: "failed", error: "interrupted", current: null, finishedAt: nowIso() })
    .where(eq(collectRuns.status, "running"))
    .run();
  const { id } = conn
    .insert(collectRuns)
    .values({ since: since.toISOString(), firstCollectDays })
    .returning({ id: collectRuns.id })
    .get();
  return (set) =>
    void conn
      .update(collectRuns)
      .set({ ...set, updatedAt: nowIso() })
      .where(eq(collectRuns.id, id))
      .run();
}

/**
 * Discover the user's repositories and queue their new work since `since` (null: `defaultSince`). A failing repository
 * does not stop the others. The progress is written to collect_runs as it goes.
 */
export function collect(
  gh: Gh,
  conn: Conn,
  cfg: Config,
  requested: Date | null,
  progress?: CollectProgress,
): CollectResult {
  if (!cfg.github_user) {
    throw new GhError(
      "no GitHub user configured: run the setup (shipwake start) or `shipwake init --github-user <login>`",
    );
  }
  syncRepos(conn, cfg);
  const { since, first } = requested ? { since: requested, first: false } : defaultSince(conn);
  const update = startRun(conn, since, first ? FIRST_COLLECT_DAYS : null);
  try {
    const found = discover(gh, cfg, since, { exactCounts: false }).filter((r) => !r.excluded);
    update({ reposTotal: found.length });
    const result: CollectResult = {
      since: day(since),
      first_collect: first ? firstCollect(since.toISOString()) : null,
      repos: found.length,
      prs: 0,
      commits: 0,
      skipped: 0,
      pending: 0,
      awaiting_approval: [],
      errors: [],
    };
    for (const [i, r] of found.entries()) {
      update({ current: r.name });
      // a never-seen repository is collected too, but its sources wait for the owner's approval
      const state = seen(conn, r.name, r.manual);
      if (state !== "excluded") {
        try {
          const added = collectRepo(gh, conn, cfg, r.name, since);
          result.prs += added.prs;
          result.commits += added.commits;
          result.skipped += added.skipped;
          progress?.(r.name, { ...added, awaiting_approval: state === "pending-approval" });
        } catch (e) {
          result.errors.push({ repo: r.name, error: (e as Error).message });
        }
      }
      const { prs, commits, skipped } = result;
      update({ reposDone: i + 1, prs, commits, skipped, errors: result.errors.length });
    }
    conn
      .insert(meta)
      .values({ key: "last_collect_at", value: nowIso() })
      .onConflictDoUpdate({ target: meta.key, set: { value: nowIso() } })
      .run();
    result.pending = queueCounts(conn).pending;
    result.awaiting_approval = conn
      .select({
        name: repos.name,
        prs: sql<number>`sum(${sources.kind} = 'pr')`.mapWith(Number),
        commits: sql<number>`sum(${sources.kind} = 'commit')`.mapWith(Number),
      })
      .from(repos)
      .innerJoin(sources, and(eq(sources.repo, repos.name), eq(sources.state, "pending")))
      .where(eq(repos.state, "pending-approval"))
      .groupBy(repos.name)
      .orderBy(repos.name)
      .all();
    update({ status: "finished", current: null, finishedAt: nowIso() });
    return result;
  } catch (e) {
    update({ status: "failed", current: null, finishedAt: nowIso(), error: (e as Error).message });
    throw e;
  }
}

const lastCollect = (conn: Conn): string | null =>
  conn.select({ value: meta.value }).from(meta).where(eq(meta.key, "last_collect_at")).get()?.value ?? null;

/** `--since` of a collect without one: a day before the last collect, or FIRST_COLLECT_DAYS on the first. */
function defaultSince(conn: Conn): { since: Date; first: boolean } {
  const last = lastCollect(conn);
  return last
    ? { since: new Date(Date.parse(last) - 86400_000), first: false }
    : { since: parseSince(null, FIRST_COLLECT_DAYS), first: true };
}

/** Pending sources of approved repositories, with the commands an agent runs to read them. */
export function queue(conn: Conn, limit?: number) {
  const rows = conn
    .select({
      id: sources.id,
      repo: sources.repo,
      kind: sources.kind,
      ref: sources.ref,
      branch: sources.branch,
      url: sources.url,
      title: sources.title,
      merged_at: sources.mergedAt,
      additions: sources.additions,
      deletions: sources.deletions,
    })
    .from(sources)
    .where(and(eq(sources.state, "pending"), sourceApproved(conn)))
    .orderBy(sources.repo, sources.mergedAt)
    .limit(limit ?? -1)
    .all();
  return rows.map((s) => ({
    ...s,
    read:
      s.kind === "pr"
        ? [
            `gh pr view ${s.ref} -R ${s.repo} --json title,body,commits,files,comments,reviews`,
            `gh pr diff ${s.ref} -R ${s.repo}`,
          ]
        : [
            `gh api repos/${s.repo}/commits/${s.ref}`,
            `gh api -H 'Accept: application/vnd.github.diff' repos/${s.repo}/commits/${s.ref}`,
          ],
  }));
}

/** Skip queued sources (also those awaiting repository approval). Returns how many were skipped. */
export function skip(conn: Conn, ids: number[], note?: string | null): number {
  return conn.transaction((tx) =>
    ids.reduce((n, id) => {
      const r = tx
        .update(sources)
        .set({ state: "skipped", note: note ?? null })
        .where(and(eq(sources.id, id), eq(sources.state, "pending")))
        .run();
      return n + Number(r.changes);
    }, 0),
  );
}

/** pending: what the agent can record; awaiting_approval: queued in repositories the owner has not approved yet. */
export function queueCounts(conn: Conn): QueueCounts {
  const counts: QueueCounts = { pending: 0, awaiting_approval: 0, done: 0, skipped: 0 };
  const st = sql<
    keyof QueueCounts
  >`CASE WHEN ${sources.state} = 'pending' AND NOT ${sourceApproved(conn)} THEN 'awaiting_approval' ELSE ${sources.state} END`;
  for (const r of conn.select({ st, n: count() }).from(sources).groupBy(st).all()) counts[r.st] = r.n;
  return counts;
}
