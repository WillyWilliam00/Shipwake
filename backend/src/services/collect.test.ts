import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { repos, sources } from "../db/schema.ts";
import type { Gh } from "../github/gh.ts";
import { defaultConfig, repoExcluded } from "../system/config.ts";
import { entry, memoryDb } from "../test-helpers.ts";
import { collect, parseSince, queue, queueCounts, skip } from "./collect.ts";
import { activity } from "./activity.ts";
import { add } from "./entries.ts";
import { approveRepo, awaitingApproval, excludeRepo, listRepos, syncRepos } from "./repos.ts";
import { report, toMarkdown } from "./report.ts";

const cfg = { ...defaultConfig(), github_user: "jdoe", exclude_owners: ["oss-org"], include_repos: ["acme/manual"] };
const since = new Date("2026-01-01");

/** A fake gh: answers by the first matching key of the command line. */
function fakeGh(calls: string[][] = [], { backMerged = true } = {}): Gh {
  const commit = (sha: string, message: string) => ({
    sha,
    html_url: `https://x/${sha}`,
    commit: { message, committer: { date: "2026-11-10T00:00:00Z" } },
  });
  const search = (list: string[], item: (r: string) => object) => ({ total_count: list.length, items: list.map(item) });
  return (args) => {
    calls.push(args);
    const cmd = args.join(" ");
    if (cmd.startsWith("api -X GET search/issues")) {
      return search(["acme/shop", "acme/shop", "oss-org/lib"], (r) => ({
        repository_url: `https://api.github.com/repos/${r}`,
      }));
    }
    if (cmd.startsWith("api -X GET search/commits"))
      return search(["acme/shop", "jdoe/dotfiles"], (r) => ({ repository: { full_name: r } }));
    if (cmd.startsWith("pr list") && /\bcommits\b/.test(args[args.indexOf("--json") + 1] ?? "")) {
      throw new Error("GraphQL: the authors connection exceeds the maximum limit of 500,000 nodes");
    }
    if (cmd.startsWith("pr list -R acme/shop")) {
      return [
        {
          number: 5,
          title: "Add cart",
          url: "u5",
          mergedAt: "2026-11-09T00:00:00Z",
          baseRefName: "main",
          additions: 3,
          deletions: 1,
          mergeCommit: { oid: "m5" },
        },
      ];
    }
    if (cmd.startsWith("pr list")) return [];
    if (cmd.includes("/branches") && !cmd.includes("repos/acme/shop/")) return [];
    if (cmd.includes("/branches")) return [{ name: "main" }, { name: "develop" }, { name: "feature-x" }];
    if (cmd.includes("commits?sha=main")) {
      return [
        commit("m5", "Add cart (#5)"),
        commit("c5a", "wip"),
        commit("d1", "Hotfix typo"),
        commit("r1", "Rebased from PR"),
        commit("mp", "Merge pull request #9 from x/y"),
      ];
    }
    if (cmd.includes("commits?sha=develop") && cmd.includes("since=2026-12")) return [];
    if (cmd.includes("commits?sha=develop"))
      return [commit("d1", "Hotfix typo"), commit("d2", "Bump version"), commit("o1", "Release fix")];
    // o1 reached develop through someone else's PR (a release back-merge); an open PR does not count
    if (cmd.includes("/commits/o1/pulls") && backMerged)
      return [{ number: 12, merged_at: "2026-11-10T00:00:00Z", user: { login: "teammate" } }];
    if (cmd.includes("/commits/d2/pulls")) return [{ number: 13, merged_at: null, user: { login: "teammate" } }];
    if (cmd.includes("/commits/r1/pulls")) return [{ merged_at: "2026-11-10T00:00:00Z", user: { login: "JDoe" } }];
    if (cmd.startsWith("api repos/acme/shop/pulls/5/commits")) return [{ sha: "c5a" }];
    if (cmd.includes("/pulls")) return [];
    throw new Error(`unexpected gh call: ${cmd}`);
  };
}

const sourceRows = (db: ReturnType<typeof memoryDb>) =>
  db
    .select({
      repo: sources.repo,
      kind: sources.kind,
      ref: sources.ref,
      branch: sources.branch,
      state: sources.state,
      note: sources.note,
    })
    .from(sources)
    .orderBy(sources.kind, sources.ref)
    .all();
const stateOf = (db: ReturnType<typeof memoryDb>, ref: string) => sourceRows(db).find((s) => s.ref === ref);

describe("collect", () => {
  it("queues PRs and direct commits once, without PR commits, PR merges or someone else's PR", () => {
    const db = memoryDb();
    const calls: string[][] = [];
    const result = collect(fakeGh(calls), db, cfg, since);
    expect(result.repos).toBe(3);
    expect(result.errors).toEqual([]);
    expect(sourceRows(db).map((r) => `${r.repo} ${r.kind} ${r.ref} ${r.branch}`)).toEqual([
      "acme/shop commit d1 main",
      "acme/shop commit d2 develop",
      "acme/shop pr 5 main",
    ]);
    // pr list never asks for commits (GraphQL node limit); PR commits come from REST once per repo
    for (const args of calls.filter((a) => a[0] === "pr" && a[1] === "list")) {
      expect(args[args.indexOf("--json") + 1].split(",")).not.toContain("commits");
    }
    expect(calls.filter((a) => a.join(" ").startsWith("api repos/acme/shop/pulls/5/commits"))).toHaveLength(1);
    const again = collect(fakeGh(), db, cfg, since);
    expect(again.prs + again.commits).toBe(0);
    // acme/shop is new: its sources wait for the owner's approval
    expect(queueCounts(db)).toEqual({ pending: 0, awaiting_approval: 3, done: 0, skipped: 0 });
    expect(again.awaiting_approval).toEqual([{ name: "acme/shop", prs: 1, commits: 2 }]);
  });

  it("says how far back a first collect without --since went, and how to go further", () => {
    const db = memoryDb();
    const first = collect(fakeGh(), db, cfg, null);
    const thirty = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    expect(first.since).toBe(thirty);
    expect(first.first_collect).toMatchObject({ days: 30, since: thirty });
    expect(first.first_collect?.older_since).toMatch(/^\d{4}-\d{2}-01$/);
    expect(first.first_collect!.older_since < thirty).toBe(true);
    expect(activity(db).collect?.first_collect).toEqual(first.first_collect);
    // later collects (default since the last one) and any explicit --since are not first collects
    expect(collect(fakeGh(), db, cfg, null).first_collect).toBeNull();
    expect(activity(db).collect?.first_collect).toBeNull();
    expect(collect(fakeGh(), memoryDb(), cfg, since)).toMatchObject({ since: "2026-01-01", first_collect: null });
  });

  it("skips queued commits the rules now exclude, never recorded ones", () => {
    const db = memoryDb();
    collect(fakeGh([], { backMerged: false }), db, cfg, since);
    expect(stateOf(db, "o1")?.state).toBe("pending");
    add(db, entry({ repo: "acme/shop" }, { sources: [{ repo: "acme/shop", kind: "commit", ref: "d1" }] }));
    const result = collect(fakeGh(), db, cfg, new Date("2026-12-01"));
    expect(result.skipped).toBe(1);
    expect(stateOf(db, "o1")).toMatchObject({
      state: "skipped",
      note: expect.stringMatching(/PR #12 by teammate/) as string,
    });
    expect(stateOf(db, "d1")?.state).toBe("done");
    expect(stateOf(db, "d2")?.state).toBe("pending");
    expect(collect(fakeGh(), db, cfg, since).skipped).toBe(0);
  });

  it("leaves recorded sources done when collected again", () => {
    const db = memoryDb();
    add(db, entry({ repo: "acme/shop" }, { sources: [{ repo: "acme/shop", kind: "pr", ref: "5" }] }));
    collect(fakeGh(), db, cfg, since);
    expect(stateOf(db, "5")?.state).toBe("done");
    expect(queueCounts(db).pending).toBe(2);
  });

  it("tells the agent how to read each source; skip removes it", () => {
    const db = memoryDb();
    collect(fakeGh(), db, cfg, since);
    approveRepo(db, cfg, "acme/shop");
    const pr = queue(db).find((s) => s.kind === "pr")!;
    expect(pr.read[0]).toMatch(/^gh pr view 5 -R acme\/shop/);
    expect(queue(db, 1)).toHaveLength(1);
    expect(skip(db, [pr.id], "trivial")).toBe(1);
    expect(skip(db, [pr.id])).toBe(0);
    expect(queueCounts(db).skipped).toBe(1);
  });

  it("reports a failing repo without stopping the others", () => {
    const db = memoryDb();
    const gh = fakeGh();
    const failing: Gh = (args) => {
      if (args.join(" ").startsWith("pr list -R jdoe/dotfiles")) throw new Error("boom");
      return gh(args);
    };
    const result = collect(failing, db, cfg, since);
    expect(result.errors.map((e) => e.repo)).toEqual(["jdoe/dotfiles"]);
    expect(result.prs).toBe(1);
  });

  it("parses short periods and dates", () => {
    const dayMs = 86400_000;
    expect(Math.abs(Date.now() - parseSince("2w").valueOf() - 14 * dayMs)).toBeLessThan(5000);
    expect(Math.abs(Date.now() - parseSince("6m").valueOf() - 180 * dayMs)).toBeLessThan(5000);
    expect(parseSince("2026-03-01").toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(() => parseSince("yesterday")).toThrow(/invalid --since/);
    expect(repoExcluded("acme/legacy-api", { exclude_owners: [], exclude_repos: ["acme/legacy-*"] })).toBe(true);
    expect(repoExcluded("acme/api", { exclude_owners: [], exclude_repos: ["acme/legacy-*"] })).toBe(false);
  });
});

/** gh fake: these repos have one merged PR each. */
function twoRepos(names = ["acme/shop", "newco/tool"]): Gh {
  return (args) => {
    const cmd = args.join(" ");
    if (cmd.startsWith("api -X GET search/issues")) {
      return {
        total_count: names.length,
        items: names.map((r) => ({ repository_url: `https://api.github.com/repos/${r}` })),
      };
    }
    if (cmd.startsWith("api -X GET search/commits")) return { total_count: 0, items: [] };
    const m = /^pr list -R (\S+)/.exec(cmd);
    if (m)
      return [
        {
          number: m[1].length,
          title: `Work in ${m[1]}`,
          url: "u",
          mergedAt: "2026-11-09T00:00:00Z",
          baseRefName: "main",
        },
      ];
    if (cmd.includes("/branches")) return [];
    throw new Error(`unexpected gh call: ${cmd}`);
  };
}

describe("repository approval", () => {
  it("collects new repos but hides them from the queue until kept or excluded", () => {
    const db = memoryDb();
    const base = { ...defaultConfig(), github_user: "jdoe" };
    add(db, entry({ repo: "acme/shop" }, { sources: [{ repo: "acme/shop", kind: "pr", ref: "1" }] }));
    expect(collect(twoRepos(), db, base, since).awaiting_approval).toEqual([
      { name: "newco/tool", prs: 1, commits: 0 },
    ]);
    expect(queue(db).map((s) => s.repo)).toEqual(["acme/shop"]);
    expect(queueCounts(db)).toEqual({ pending: 1, awaiting_approval: 1, done: 1, skipped: 0 });
    expect(awaitingApproval(db).map((r) => [r.name, r.prs])).toEqual([["newco/tool", 1]]);
    expect(toMarkdown(report(db, since))).toMatch(
      /## New repositories awaiting approval\n\n- newco\/tool: 1 PR\(s\), 0 commit\(s\) queued/,
    );

    const kept = approveRepo(db, base, "NEWCO/tool");
    expect(kept).toMatchObject({ repo: "newco/tool", config_changed: false });
    expect(queue(db)).toHaveLength(2);
    collect(twoRepos(), db, base, since);
    expect(awaitingApproval(db)).toEqual([]);

    const ex = excludeRepo(db, base, "newco/tool");
    expect(ex.config.exclude_repos).toEqual(["newco/tool"]);
    expect(ex.skipped).toBe(1);
    expect(db.select({ note: sources.note }).from(sources).where(eq(sources.repo, "newco/tool")).get()?.note).toMatch(
      /excluded/,
    );
    expect(collect(twoRepos(), db, ex.config, since).repos).toBe(1);
    const back = approveRepo(db, { ...ex.config, exclude_repos: [], exclude_owners: ["newco"] }, "newco/tool");
    expect(back.config.include_repos).toEqual(["newco/tool"]);
    expect(() => approveRepo(db, base, "nobody/never-seen")).toThrow(/unknown repository/);
    expect(() => approveRepo(db, base, "not a repo")).toThrow(/owner\/name/);
  });

  it("applies the config's manual choices to the repos' state", () => {
    const db = memoryDb();
    const base = { ...defaultConfig(), github_user: "jdoe", include_repos: ["solo/manual"] };
    collect(twoRepos(["newco/tool", "oss/lib"]), db, base, since);
    expect(Object.fromEntries(listRepos(db).map((r) => [r.name, r.state]))).toEqual({
      "solo/manual": "approved",
      "newco/tool": "pending-approval",
      "oss/lib": "pending-approval",
    });
    syncRepos(db, { ...base, exclude_owners: ["oss"] });
    expect(db.select({ state: repos.state }).from(repos).where(eq(repos.name, "oss/lib")).get()?.state).toBe(
      "excluded",
    );
    expect(stateOf(db, "3")?.state ?? sourceRows(db).find((s) => s.repo === "oss/lib")?.state).toBe("skipped");
    syncRepos(db, base);
    expect(db.select({ state: repos.state }).from(repos).where(eq(repos.name, "oss/lib")).get()?.state).toBe(
      "approved",
    );
  });
});
