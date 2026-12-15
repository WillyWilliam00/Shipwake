// Repository approval. collect queues sources of a repository it has never seen, but marks the repository
// pending-approval: its sources do not reach the agent until the owner keeps (approves) or excludes it.
// The config stays the source of truth for manual decisions: include_repos are approved, exclude_* excluded.
import { repoExcluded } from "./collect.ts";
import type { Config } from "./config.ts";
import { all, get, nowIso, run, type DB } from "./db.ts";

export type RepoState = "approved" | "excluded" | "pending-approval";

export class RepoError extends Error {}

/** SQL condition: the source aliased `s` belongs to a repository the agent may record (approved, or unknown to the table). */
export const sourceApproved = (alias = "s") => `NOT EXISTS (SELECT 1 FROM repos r WHERE r.name = ${alias}.repo AND r.state != 'approved')`;

export const EXCLUDED_NOTE = "repository excluded by the owner";

const NAME = /^[\w.-]+\/[\w.-]+$/;
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function setState(db: DB, name: string, state: RepoState): void {
  run(db, `INSERT INTO repos(name, state, decided_at) VALUES (:name, :state, :now)
           ON CONFLICT(name) DO UPDATE SET state = excluded.state, decided_at = excluded.decided_at WHERE state != excluded.state`,
  { name, state, now: nowIso() });
}

/** Mark the queued sources of an excluded repository skipped (recorded ones are never touched). */
function skipQueued(db: DB, name: string): number {
  return Number(run(db, "UPDATE sources SET state = 'skipped', note = ? WHERE repo = ? COLLATE NOCASE AND state = 'pending'", [EXCLUDED_NOTE, name]).changes);
}

/**
 * Apply the config's manual decisions to the repos table: include_repos become approved, repositories
 * matching exclude_owners/exclude_repos become excluded (their queued sources skipped), and a repository
 * excluded here whose exclusion was removed from the config becomes approved again.
 */
export function syncRepos(db: DB, cfg: Config): { approved: string[]; excluded: string[] } {
  const changed = { approved: [] as string[], excluded: [] as string[] };
  for (const name of cfg.include_repos) {
    if (!NAME.test(name)) continue;
    const row = get(db, "SELECT state FROM repos WHERE name = ?", [name]);
    if (row?.state !== "approved") {
      setState(db, name, "approved");
      changed.approved.push(name);
    }
  }
  const manual = (name: string) => cfg.include_repos.some((x) => sameName(x, name));
  for (const r of all(db, "SELECT name, state FROM repos")) {
    if (manual(r.name)) continue;
    const excluded = repoExcluded(r.name, cfg);
    if (excluded && r.state !== "excluded") {
      setState(db, r.name, "excluded");
      skipQueued(db, r.name);
      changed.excluded.push(r.name);
    } else if (!excluded && r.state === "excluded") {
      setState(db, r.name, "approved");
      changed.approved.push(r.name);
    } else if (excluded) {
      skipQueued(db, r.name); // sources queued before the exclusion
    }
  }
  return changed;
}

/** collect found `name`: register it if new (pending-approval, or approved when added by hand). Returns its state. */
export function seen(db: DB, name: string, manual = false): RepoState {
  run(db, "INSERT INTO repos(name, state, decided_at) VALUES (?, ?, ?) ON CONFLICT(name) DO NOTHING",
    [name, manual ? "approved" : "pending-approval", manual ? nowIso() : null]);
  return get(db, "SELECT state FROM repos WHERE name = ?", [name]).state;
}

export interface RepoInfo { name: string; state: RepoState; first_seen_at: string; decided_at: string | null; prs: number; commits: number; recorded: number }

/** Known repositories with the number of queued PRs and commits and of recorded sources. */
export function listRepos(db: DB, state?: RepoState): RepoInfo[] {
  return all(db, `
    SELECT r.name, r.state, r.first_seen_at, r.decided_at,
           (SELECT count(*) FROM sources s WHERE s.repo = r.name AND s.state = 'pending' AND s.kind = 'pr') AS prs,
           (SELECT count(*) FROM sources s WHERE s.repo = r.name AND s.state = 'pending' AND s.kind = 'commit') AS commits,
           (SELECT count(*) FROM sources s WHERE s.repo = r.name AND s.state = 'done') AS recorded
    FROM repos r ${state ? "WHERE r.state = :state" : ""}
    ORDER BY CASE r.state WHEN 'pending-approval' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, r.name COLLATE NOCASE`,
  state ? { state } : {}).map((r) => ({ ...r, prs: Number(r.prs), commits: Number(r.commits), recorded: Number(r.recorded) })) as RepoInfo[];
}

export const awaitingApproval = (db: DB) => listRepos(db, "pending-approval");

function known(db: DB, name: string): string {
  if (!NAME.test(name)) throw new RepoError(`repository must be owner/name: ${JSON.stringify(name)}`);
  const row = get(db, "SELECT name FROM repos WHERE name = ?", [name]);
  if (!row) throw new RepoError(`unknown repository ${name}: devlog collect has not found it (add it with devlog init --include ${name})`);
  return row.name;
}

/**
 * Keep a repository: its queued sources go to the agent. When the config excludes it (an owner or a
 * pattern), it is added to include_repos so the decision sticks; the caller saves the returned config.
 */
export function approveRepo(db: DB, cfg: Config, input: string): { repo: string; state: RepoState; queued: number; config_changed: boolean; config: Config } {
  const name = known(db, input);
  let configChanged = false;
  const next = structuredClone(cfg);
  const exact = next.exclude_repos.filter((p) => sameName(p, name));
  if (exact.length) {
    next.exclude_repos = next.exclude_repos.filter((p) => !sameName(p, name));
    configChanged = true;
  }
  if (repoExcluded(name, next) && !next.include_repos.some((x) => sameName(x, name))) {
    next.include_repos.push(name);
    configChanged = true;
  }
  setState(db, name, "approved");
  const queued = Number(get(db, "SELECT count(*) AS n FROM sources WHERE repo = ? AND state = 'pending'", [name])!.n);
  return { repo: name, state: "approved", queued, config_changed: configChanged, config: next };
}

/** Exclude a repository: added to the config's exclude_repos, its queued sources skipped with a note. */
export function excludeRepo(db: DB, cfg: Config, input: string): { repo: string; state: RepoState; skipped: number; config_changed: boolean; config: Config } {
  const name = known(db, input);
  const next = structuredClone(cfg);
  let configChanged = false;
  if (next.include_repos.some((x) => sameName(x, name))) {
    next.include_repos = next.include_repos.filter((x) => !sameName(x, name));
    configChanged = true;
  }
  if (!repoExcluded(name, next)) {
    next.exclude_repos.push(name);
    configChanged = true;
  }
  setState(db, name, "excluded");
  return { repo: name, state: "excluded", skipped: skipQueued(db, name), config_changed: configChanged, config: next };
}
