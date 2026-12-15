// `devlog collect`: find merged PRs and central-branch commits on GitHub and queue them.
// Everything goes through the gh CLI. Repositories are discovered with GitHub search (GraphQL
// contributionsCollection is empty for most org repos, so it is not used). Calls are retried on GitHub rate limits
// and search calls are spaced out (search allows 30 requests per minute).
import { spawnSync } from "node:child_process";
import { all, get, nowIso, run, transaction, type DB } from "./db.ts";
import type { Config } from "./config.ts";
import { seen, sourceApproved, syncRepos } from "./repos.ts";

export type Gh = (args: string[]) => any;

export class GhError extends Error {}

export function ghToken(account: string): string | null {
  if (!account) return null;
  const p = spawnSync("gh", ["auth", "token", "--user", account], { encoding: "utf8" });
  return p.status === 0 ? p.stdout.trim() || null : null;
}

/** One raw `gh` run. */
export type GhRun = (args: string[]) => { status: number | null; stdout: string; stderr: string; error?: Error };

export interface GhOptions {
  run?: GhRun;
  /** Blocking sleep (the gh wrapper is synchronous). */
  sleep?: (ms: number) => void;
  now?: () => number;
  log?: (line: string) => void;
  /** Longest total wait for one call before a rate limit is reported as an error. */
  maxWaitMs?: number;
  /** Minimum gap between two search API calls (search allows 30 requests per minute). */
  searchIntervalMs?: number;
}

const sleepSync = (ms: number) => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };
const RATE_LIMITED = /secondary rate limit|rate limit (already )?exceeded|HTTP 429|abuse detection/i;

/** `gh api -i` output: status code, lower-case headers, body. Other output is all body. */
function splitHeaders(stdout: string): { status: number | null; headers: Record<string, string>; body: string } {
  if (!stdout.startsWith("HTTP/")) return { status: null, headers: {}, body: stdout };
  const m = stdout.match(/\r?\n\r?\n/);
  const head = m ? stdout.slice(0, m.index) : stdout;
  const body = m ? stdout.slice(m.index! + m[0].length) : "";
  const [statusLine, ...lines] = head.split(/\r?\n/);
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return { status: Number(statusLine.split(" ")[1]) || null, headers, body };
}

const isSearch = (args: string[]) => args[0] === "search" || (args[0] === "api" && args.some((a) => /^\/?search\//.test(a)));

/**
 * `gh <args>` as `account`, via GH_TOKEN, without switching the active gh account.
 * Rate-limited calls (403/429) are retried after `retry-after`, the primary limit's reset, or 60 s doubling,
 * up to `maxWaitMs` in total per call; other errors fail at once. Search calls are spaced `searchIntervalMs` apart.
 */
export function makeGh(account = "", opts: GhOptions = {}): Gh {
  let run = opts.run;
  if (!run) {
    const token = ghToken(account);
    const env = token ? { ...process.env, GH_TOKEN: token } : process.env;
    run = (args) => spawnSync("gh", args, { encoding: "utf8", env, maxBuffer: 256 * 1024 * 1024 });
  }
  const { sleep = sleepSync, now = Date.now, log = (line: string) => console.error(line), maxWaitMs = 300_000, searchIntervalMs = 2_100 } = opts;
  let lastSearch = -Infinity;
  return (args) => {
    const paginate = args.includes("--paginate");
    // headers (retry-after, rate limit reset) are only available from `gh api -i` on single requests
    const withHeaders = args[0] === "api" && !paginate && !args.includes("-i") && !args.includes("--include");
    const callArgs = withHeaders ? ["api", "-i", ...args.slice(1)] : args;
    const search = isSearch(args);
    let waited = 0;
    let backoff = 60_000;
    for (;;) {
      if (search) {
        const gap = lastSearch + searchIntervalMs - now();
        if (gap > 0) sleep(gap);
        lastSearch = now();
      }
      const p = run!(callArgs);
      if (p.error) throw new GhError(`gh not available: ${p.error.message}`);
      const { status, headers, body } = withHeaders ? splitHeaders(p.stdout) : { status: null, headers: {} as Record<string, string>, body: p.stdout };
      if (p.status === 0) {
        const text = body.trim();
        if (!text) return [];
        if (args[0] === "api" && paginate) return JSON.parse(`[${text.replace(/\]\s*\[/g, "],[")}]`).flat();
        return JSON.parse(text);
      }
      const failure = `gh ${args.slice(0, 3).join(" ")}… failed: ${p.stderr.trim().slice(0, 500)}`;
      const limited = status === 429 || ((status === null || status === 403) && RATE_LIMITED.test(`${p.stderr}\n${body}`));
      if (!limited || waited >= maxWaitMs) throw new GhError(failure);
      let wait: number;
      if (headers["retry-after"] && Number.isFinite(Number(headers["retry-after"]))) wait = Number(headers["retry-after"]) * 1000;
      else if (headers["x-ratelimit-remaining"] === "0" && headers["x-ratelimit-reset"]) wait = Number(headers["x-ratelimit-reset"]) * 1000 - now() + 1000;
      else { wait = backoff; backoff *= 2; }
      wait = Math.min(Math.max(wait, 1000), maxWaitMs - waited);
      log(`GitHub rate limit, waiting ${Math.round(wait / 1000)} s…`);
      sleep(wait);
      waited += wait;
    }
  };
}

export function ghAccounts(): { login: string; active: boolean; state: string }[] {
  const p = spawnSync("gh", ["auth", "status", "--json", "hosts"], { encoding: "utf8" });
  if (p.status !== 0 || !p.stdout.trim()) return [];
  const hosts = JSON.parse(p.stdout).hosts ?? {};
  return (hosts["github.com"] ?? []).map((a: any) => ({ login: a.login, active: Boolean(a.active), state: a.state }));
}

/** "1d", "2w", "6m", "1y" or an ISO date. */
export function parseSince(value?: string | null, defaultDays = 30): Date {
  const now = Date.now();
  if (!value) return new Date(now - defaultDays * 86400_000);
  const m = value.trim().toLowerCase().match(/^(\d+)\s*([hdwmy])$/);
  if (m) {
    const days = Number(m[1]) * { h: 1 / 24, d: 1, w: 7, m: 30, y: 365 }[m[2] as "h"];
    return new Date(now - days * 86400_000);
  }
  const d = new Date(value);
  if (Number.isNaN(d.valueOf())) throw new Error(`invalid --since ${JSON.stringify(value)}: use 1d, 2w, 6m, 1y or a date`);
  return d;
}

const day = (d: Date) => d.toISOString().slice(0, 10);
const glob = (pattern: string) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "i");

export function repoExcluded(repo: string, cfg: Pick<Config, "exclude_owners" | "exclude_repos">): boolean {
  const owner = repo.split("/")[0].toLowerCase();
  if (cfg.exclude_owners.some((o) => o.toLowerCase() === owner)) return true;
  return cfg.exclude_repos.some((p) => glob(p).test(repo));
}

export interface DiscoveredRepo { name: string; prs: number; commits: number; excluded: boolean; manual: boolean }

/**
 * Repos with a search hit, with hit counts: one search of 100 results, then the same search excluding the repos
 * already seen (`-repo:a/b`), until nothing new turns up. Counts are exact when a round returned all of its
 * results; otherwise (only if `exactCounts`) one `repo:` search per repo gets `total_count`, else they are lower bounds.
 */
function searchRepos(gh: Gh, kind: "issues" | "commits", query: string, repoOf: (item: any) => string, exactCounts: boolean): Map<string, number> {
  const counts = new Map<string, number>();
  const unsure: string[] = [];
  for (;;) {
    const q = [query, ...[...counts.keys()].map((r) => `-repo:${r}`)].join(" ");
    const res = gh(["api", "-X", "GET", `search/${kind}`, "-f", `q=${q}`, "-f", "per_page=100"]);
    const items: any[] = res.items ?? [];
    const round = new Map<string, number>();
    for (const item of items) {
      const repo = repoOf(item);
      if (repo && !counts.has(repo)) round.set(repo, (round.get(repo) ?? 0) + 1);
    }
    for (const [repo, n] of round) counts.set(repo, n);
    const complete = Number(res.total_count ?? 0) <= items.length;
    if (!complete) unsure.push(...round.keys());
    if (complete || round.size === 0) break;
  }
  if (exactCounts) {
    for (const repo of unsure) {
      counts.set(repo, Number(gh(["api", "-X", "GET", `search/${kind}`, "-f", `q=${query} repo:${repo}`, "-f", "per_page=1"]).total_count ?? counts.get(repo)));
    }
  }
  return counts;
}

/** Repos where the user merged PRs or authored commits since `since`, plus manual additions. */
export function discover(gh: Gh, cfg: Config, since: Date, { exactCounts = true } = {}): DiscoveredRepo[] {
  const user = cfg.github_user;
  const repos = new Map<string, DiscoveredRepo>();
  const entry = (name: string) => repos.get(name) ?? repos.set(name, { name, prs: 0, commits: 0, excluded: false, manual: false }).get(name)!;
  const prs = searchRepos(gh, "issues", `author:${user} type:pr is:merged merged:>=${day(since)}`,
    (pr) => String(pr.repository_url ?? "").split("/repos/")[1] ?? "", exactCounts);
  for (const [name, n] of prs) entry(name).prs = n;
  const commits = searchRepos(gh, "commits", `author:${user} author-date:>=${day(since)}`, (c) => c.repository?.full_name ?? "", exactCounts);
  for (const [name, n] of commits) entry(name).commits = n;
  for (const name of cfg.include_repos) entry(name).manual = true;
  for (const r of repos.values()) r.excluded = !r.manual && repoExcluded(r.name, cfg);
  return [...repos.values()].sort((a, b) => Number(a.excluded) - Number(b.excluded) || b.prs + b.commits - (a.prs + a.commits) || a.name.localeCompare(b.name));
}

/**
 * Why a central-branch commit by the user is not a direct commit, or null if it is one.
 * Only the user's own PRs and their truly direct commits are recorded: a commit that reached the branch
 * inside a merged PR is work of that PR, so it is the user's PR (already queued) or someone else's
 * (e.g. a release back-merge), which is not queued.
 */
function commitExclusion(gh: Gh, repo: string, user: string, sha: string, isPrCommit: (sha: string) => boolean): string | null {
  if (isPrCommit(sha)) return "commit of one of your PRs";
  // commits rebased in from a PR get new SHAs: ask GitHub which merged PRs contain them
  const merged = (gh(["api", `repos/${repo}/commits/${sha}/pulls`]) as any[]).filter((p) => p.merged_at);
  const author = (p: any) => String(p.user?.login ?? "").toLowerCase();
  if (merged.some((p) => author(p) === user.toLowerCase())) return "commit of one of your PRs";
  const other = merged[0];
  if (other) return `reached the branch through PR #${other.number} by ${other.user?.login ?? "someone else"}, not a direct commit`;
  return null;
}

interface QueuedSource { repo: string; kind: "pr" | "commit"; ref: string; branch: string | null; url: string | null; title: string | null; merged_at: string | null; additions: number | null; deletions: number | null }

const queueSource = (db: DB, s: QueuedSource) => Number(run(db, `
  INSERT INTO sources(repo, kind, ref, branch, url, title, merged_at, additions, deletions)
  VALUES (:repo, :kind, :ref, :branch, :url, :title, :merged_at, :additions, :deletions)
  ON CONFLICT(repo, kind, ref) DO NOTHING`, { ...s }).changes) > 0;

/** Queue one repo's merged PRs by the user and their direct commits/merges on central branches. Idempotent. */
export function collectRepo(gh: Gh, db: DB, cfg: Config, repo: string, since: Date) {
  const user = cfg.github_user;
  const prs: any[] = gh(["pr", "list", "-R", repo, "--author", user, "--state", "merged", "--limit", "1000",
    "--search", `merged:>=${day(since)}`, "--json", "number,title,url,mergedAt,baseRefName,additions,deletions,mergeCommit"]);
  // Not `--json commits`: its nested authors connection times 100 PRs per page exceeds GitHub's GraphQL
  // node limit (500,000). PR commit SHAs come from REST, fetched only once a branch commit needs checking.
  let prShas: Set<string> | null = null;
  const isPrCommit = (sha: string) => {
    if (!prShas) {
      prShas = new Set(prs.map((pr) => pr.mergeCommit?.oid).filter(Boolean));
      for (const pr of prs) {
        for (const c of gh(["api", `repos/${repo}/pulls/${pr.number}/commits?per_page=100`, "--paginate"]) as any[]) prShas.add(c.sha);
      }
    }
    return prShas.has(sha);
  };
  const branches = new Set((gh(["api", `repos/${repo}/branches?per_page=100`, "--paginate"]) as any[]).map((b) => b.name));
  const commits = new Map<string, QueuedSource>();
  // Pending commit sources from an earlier collect that the rules below now exclude: skipped, not deleted.
  const excluded = new Map<number, string>();
  const checked = new Set<string>();
  for (const branch of cfg.branches.filter((b) => branches.has(b))) {
    const list: any[] = gh(["api", `repos/${repo}/commits?sha=${encodeURIComponent(branch)}&author=${encodeURIComponent(user)}&since=${since.toISOString()}&per_page=100`, "--paginate"]);
    for (const c of list) {
      if (checked.has(c.sha)) continue;
      checked.add(c.sha);
      const message: string = c.commit?.message ?? "";
      if (message.startsWith("Merge pull request #")) continue; // a PR merge belongs to that PR
      const existing = get(db, "SELECT id, state FROM sources WHERE repo = ? AND kind = 'commit' AND ref = ?", [repo, c.sha]);
      if (existing && existing.state !== "pending") continue; // recorded or skipped: never touched again
      const reason = commitExclusion(gh, repo, user, c.sha, isPrCommit);
      if (reason) {
        if (existing) excluded.set(Number(existing.id), reason);
        continue;
      }
      if (existing) continue;
      commits.set(c.sha, {
        repo, kind: "commit", ref: c.sha, branch, url: c.html_url ?? null, title: message.split("\n")[0].slice(0, 200),
        merged_at: c.commit?.committer?.date ?? null, additions: null, deletions: null,
      });
    }
  }
  // queued by an earlier collect (perhaps with a longer --since) and not listed above: check them too
  for (const row of all(db, "SELECT id, ref FROM sources WHERE repo = ? AND kind = 'commit' AND state = 'pending'", [repo])) {
    if (checked.has(row.ref)) continue;
    const reason = commitExclusion(gh, repo, user, row.ref, isPrCommit);
    if (reason) excluded.set(Number(row.id), reason);
  }
  return transaction(db, () => {
    let newPrs = 0;
    let newCommits = 0;
    for (const pr of prs) {
      newPrs += Number(queueSource(db, {
        repo, kind: "pr", ref: String(pr.number), branch: pr.baseRefName ?? null, url: pr.url ?? null, title: pr.title ?? null,
        merged_at: pr.mergedAt ?? null, additions: pr.additions ?? null, deletions: pr.deletions ?? null,
      }));
    }
    for (const c of commits.values()) newCommits += Number(queueSource(db, c));
    let skipped = 0;
    for (const [id, note] of excluded) {
      skipped += Number(run(db, "UPDATE sources SET state = 'skipped', note = ? WHERE id = ? AND state = 'pending'", [note, id]).changes);
    }
    return { prs: newPrs, commits: newCommits, skipped };
  });
}

export interface CollectResult {
  repos: number; prs: number; commits: number; skipped: number; pending: number;
  /** repositories whose queued sources wait for the owner (devlog repos review) */
  awaiting_approval: { name: string; prs: number; commits: number }[];
  errors: { repo: string | null; error: string }[];
}

export type CollectProgress = (repo: string, added: { prs: number; commits: number; skipped: number; awaiting_approval: boolean }) => void;

export function collect(gh: Gh, db: DB, cfg: Config, since: Date, progress?: CollectProgress): CollectResult {
  if (!cfg.github_user) throw new GhError("no GitHub user configured: run the setup (devlog start) or `devlog init --github-user <login>`");
  transaction(db, () => syncRepos(db, cfg));
  const repos = discover(gh, cfg, since, { exactCounts: false }).filter((r) => !r.excluded);
  const result: CollectResult = { repos: repos.length, prs: 0, commits: 0, skipped: 0, pending: 0, awaiting_approval: [], errors: [] };
  for (const r of repos) {
    // a never-seen repository is collected too, but its sources wait for the owner's approval
    const state = seen(db, r.name, r.manual);
    if (state === "excluded") continue;
    try {
      const added = collectRepo(gh, db, cfg, r.name, since);
      result.prs += added.prs;
      result.commits += added.commits;
      result.skipped += added.skipped;
      progress?.(r.name, { ...added, awaiting_approval: state === "pending-approval" });
    } catch (e) {
      result.errors.push({ repo: r.name, error: (e as Error).message });
    }
  }
  run(db, "INSERT INTO meta(key, value) VALUES ('last_collect_at', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [nowIso()]);
  result.pending = queueCounts(db).pending;
  result.awaiting_approval = all(db, `SELECT r.name, sum(s.kind = 'pr') AS prs, sum(s.kind = 'commit') AS commits FROM repos r
    JOIN sources s ON s.repo = r.name AND s.state = 'pending' WHERE r.state = 'pending-approval' GROUP BY r.name ORDER BY r.name`)
    .map((r) => ({ name: r.name, prs: Number(r.prs), commits: Number(r.commits) }));
  return result;
}

export const lastCollect = (db: DB): string | null => get(db, "SELECT value FROM meta WHERE key = 'last_collect_at'")?.value ?? null;

/** Pending sources of approved repositories, with the commands an agent runs to read them. */
export function queue(db: DB, limit?: number) {
  return all(db, `SELECT id, repo, kind, ref, branch, url, title, merged_at, additions, deletions FROM sources s
                  WHERE state = 'pending' AND ${sourceApproved("s")} ORDER BY repo, merged_at${limit ? " LIMIT " + Math.floor(limit) : ""}`).map((s) => ({
    ...s,
    read: s.kind === "pr"
      ? [`gh pr view ${s.ref} -R ${s.repo} --json title,body,commits,files,comments,reviews`, `gh pr diff ${s.ref} -R ${s.repo}`]
      : [`gh api repos/${s.repo}/commits/${s.ref}`, `gh api -H 'Accept: application/vnd.github.diff' repos/${s.repo}/commits/${s.ref}`],
  }));
}

/** Skip queued sources (also those awaiting repository approval). */
export function skip(db: DB, ids: number[], note?: string | null): number {
  return transaction(db, () => ids.reduce((n, id) =>
    n + Number(run(db, "UPDATE sources SET state = 'skipped', note = ? WHERE id = ? AND state = 'pending'", [note ?? null, id]).changes), 0));
}

/** pending: what the agent can record; awaiting_approval: queued in repositories the owner has not approved yet. */
export function queueCounts(db: DB) {
  const counts = { pending: 0, awaiting_approval: 0, done: 0, skipped: 0 };
  for (const r of all(db, `SELECT CASE WHEN state = 'pending' AND NOT ${sourceApproved("s")} THEN 'awaiting_approval' ELSE state END AS st,
                                  count(*) AS n FROM sources s GROUP BY st`)) counts[r.st as keyof typeof counts] = Number(r.n);
  return counts;
}
