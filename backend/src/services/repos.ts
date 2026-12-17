// Repository approval. collect queues sources of a repository it has never seen, but marks the repository
// pending-approval: its sources do not reach the agent until the owner keeps (approves) or excludes it.
// The config stays the source of truth for manual decisions: include_repos are approved, exclude_* excluded.
import type { Config, RepoInfo, RepoState } from "@shipwake/shared";
import { and, eq, ne, notExists, sql } from "drizzle-orm";
import type { Conn } from "../db/client.ts";
import { repos, sources } from "../db/schema.ts";
import { repoExcluded } from "../system/config.ts";
import { nowIso } from "./entries.ts";
import { invalid, notFound } from "./errors.ts";

/** Condition: the source belongs to a repository the agent may record (approved, or unknown to the table). */
export const sourceApproved = (conn: Conn) =>
  notExists(
    conn
      .select({ name: repos.name })
      .from(repos)
      .where(and(eq(repos.name, sources.repo), ne(repos.state, "approved"))),
  );

const EXCLUDED_NOTE = "repository excluded by the owner";

const NAME = /^[\w.-]+\/[\w.-]+$/;
const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function setState(conn: Conn, name: string, state: RepoState): void {
  conn
    .insert(repos)
    .values({ name, state, decidedAt: nowIso() })
    .onConflictDoUpdate({
      target: repos.name,
      set: { state, decidedAt: nowIso() },
      setWhere: ne(repos.state, state),
    })
    .run();
}

/** Mark the queued sources of an excluded repository skipped (recorded ones are never touched). */
function skipQueued(conn: Conn, name: string): number {
  const r = conn
    .update(sources)
    .set({ state: "skipped", note: EXCLUDED_NOTE })
    .where(and(sql`${sources.repo} = ${name} COLLATE NOCASE`, eq(sources.state, "pending")))
    .run();
  return Number(r.changes);
}

const stateOf = (conn: Conn, name: string) =>
  conn.select({ name: repos.name, state: repos.state }).from(repos).where(eq(repos.name, name)).get();

/**
 * Apply the config's manual decisions to the repos table: include_repos become approved, repositories matching
 * exclude_owners/exclude_repos become excluded (their queued sources skipped), and a repository excluded here whose
 * exclusion was removed from the config becomes approved again.
 */
export function syncRepos(conn: Conn, cfg: Config): { approved: string[]; excluded: string[] } {
  return conn.transaction((tx) => {
    const changed = { approved: [] as string[], excluded: [] as string[] };
    for (const name of cfg.include_repos) {
      if (!NAME.test(name)) continue;
      if (stateOf(tx, name)?.state !== "approved") {
        setState(tx, name, "approved");
        changed.approved.push(name);
      }
    }
    const manual = (name: string) => cfg.include_repos.some((x) => sameName(x, name));
    for (const r of tx.select({ name: repos.name, state: repos.state }).from(repos).all()) {
      if (manual(r.name)) continue;
      const excluded = repoExcluded(r.name, cfg);
      if (excluded && r.state !== "excluded") {
        setState(tx, r.name, "excluded");
        skipQueued(tx, r.name);
        changed.excluded.push(r.name);
      } else if (!excluded && r.state === "excluded") {
        setState(tx, r.name, "approved");
        changed.approved.push(r.name);
      } else if (excluded) {
        skipQueued(tx, r.name); // sources queued before the exclusion
      }
    }
    return changed;
  });
}

/** collect found `name`: register it if new (pending-approval, or approved when added by hand). Returns its state. */
export function seen(conn: Conn, name: string, manual = false): RepoState {
  conn
    .insert(repos)
    .values({ name, state: manual ? "approved" : "pending-approval", decidedAt: manual ? nowIso() : null })
    .onConflictDoNothing()
    .run();
  return stateOf(conn, name)!.state;
}

const queued = (kind: "pr" | "commit") =>
  sql<number>`(SELECT count(*) FROM ${sources} WHERE ${sources.repo} = ${repos.name} AND ${sources.state} = 'pending' AND ${sources.kind} = ${kind})`.mapWith(
    Number,
  );

/** Known repositories with the number of queued PRs and commits and of recorded sources. */
export function listRepos(conn: Conn, state?: RepoState): RepoInfo[] {
  return conn
    .select({
      name: repos.name,
      state: repos.state,
      first_seen_at: repos.firstSeenAt,
      decided_at: repos.decidedAt,
      prs: queued("pr"),
      commits: queued("commit"),
      recorded:
        sql<number>`(SELECT count(*) FROM ${sources} WHERE ${sources.repo} = ${repos.name} AND ${sources.state} = 'done')`.mapWith(
          Number,
        ),
    })
    .from(repos)
    .where(state ? eq(repos.state, state) : undefined)
    .orderBy(sql`CASE ${repos.state} WHEN 'pending-approval' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END`, repos.name)
    .all();
}

export const awaitingApproval = (conn: Conn) => listRepos(conn, "pending-approval");

function known(conn: Conn, name: string): string {
  if (!NAME.test(name)) throw invalid(`repository must be owner/name: ${JSON.stringify(name)}`);
  const row = stateOf(conn, name);
  if (!row) {
    throw notFound(
      `unknown repository ${name}: shipwake collect has not found it (add it with shipwake init --include ${name})`,
    );
  }
  return row.name;
}

export interface RepoDecision {
  repo: string;
  state: RepoState;
  config_changed: boolean;
  /** The config with the decision applied; the caller saves it when config_changed. */
  config: Config;
}

/**
 * Keep a repository: its queued sources go to the agent. When the config excludes it (an owner or a pattern), it is
 * added to include_repos so the decision sticks.
 */
export function approveRepo(conn: Conn, cfg: Config, input: string): RepoDecision & { queued: number } {
  return conn.transaction((tx) => {
    const name = known(tx, input);
    let configChanged = false;
    const next = structuredClone(cfg);
    if (next.exclude_repos.some((p) => sameName(p, name))) {
      next.exclude_repos = next.exclude_repos.filter((p) => !sameName(p, name));
      configChanged = true;
    }
    if (repoExcluded(name, next) && !next.include_repos.some((x) => sameName(x, name))) {
      next.include_repos.push(name);
      configChanged = true;
    }
    setState(tx, name, "approved");
    const count = tx
      .select({ id: sources.id })
      .from(sources)
      .where(and(eq(sources.repo, name), eq(sources.state, "pending")))
      .all().length;
    return { repo: name, state: "approved", queued: count, config_changed: configChanged, config: next };
  });
}

/** Exclude a repository: added to the config's exclude_repos, its queued sources skipped with a note. */
export function excludeRepo(conn: Conn, cfg: Config, input: string): RepoDecision & { skipped: number } {
  return conn.transaction((tx) => {
    const name = known(tx, input);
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
    setState(tx, name, "excluded");
    return {
      repo: name,
      state: "excluded",
      skipped: skipQueued(tx, name),
      config_changed: configChanged,
      config: next,
    };
  });
}
