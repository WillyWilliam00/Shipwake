import assert from "node:assert/strict";
import { test } from "node:test";
import { all } from "../src/db.ts";
import { collect, discover, parseSince, queue, queueCounts, repoExcluded, skip, type Gh } from "../src/collect.ts";
import { defaultConfig } from "../src/config.ts";
import { add } from "../src/entries.ts";
import { entry, memoryDb } from "./helpers.ts";

const cfg = { ...defaultConfig(), github_user: "jdoe", exclude_owners: ["oss-org"], include_repos: ["acme/manual"] };

/** A fake gh: answers by the first matching key of the command line. */
function fakeGh(calls: string[][] = [], { backMerged = true } = {}): Gh {
  const commit = (sha: string, message: string) => ({ sha, html_url: `https://x/${sha}`, commit: { message, committer: { date: "2026-11-10T00:00:00Z" } } });
  return (args) => {
    calls.push(args);
    const cmd = args.join(" ");
    if (cmd.startsWith("search prs")) return [{ repository: { nameWithOwner: "acme/shop" } }, { repository: { nameWithOwner: "acme/shop" } }, { repository: { nameWithOwner: "oss-org/lib" } }];
    if (cmd.startsWith("search commits")) return [{ repository: { fullName: "acme/shop" } }, { repository: { fullName: "jdoe/dotfiles" } }];
    // real GitHub rejects `commits` on a 1000-PR list: its authors connection exceeds the GraphQL node limit
    if (cmd.startsWith("pr list") && /\bcommits\b/.test(args[args.indexOf("--json") + 1] ?? "")) {
      throw new Error("GraphQL: By the time this query traverses to the authors connection, it is requesting up to 1,000,000 possible nodes which exceeds the maximum limit of 500,000.");
    }
    if (cmd.startsWith("pr list -R acme/shop")) {
      return [{ number: 5, title: "Add cart", url: "u5", mergedAt: "2026-11-09T00:00:00Z", baseRefName: "main", additions: 3, deletions: 1, mergeCommit: { oid: "m5" } }];
    }
    if (cmd.startsWith("pr list")) return [];
    if (cmd.includes("/branches") && !cmd.includes("repos/acme/shop/")) return [];
    if (cmd.includes("/branches")) return [{ name: "main" }, { name: "develop" }, { name: "feature-x" }];
    if (cmd.includes("commits?sha=main")) return [commit("m5", "Add cart (#5)"), commit("c5a", "wip"), commit("d1", "Hotfix typo"), commit("r1", "Rebased from PR"), commit("mp", "Merge pull request #9 from x/y")];
    if (cmd.includes("commits?sha=develop") && cmd.includes("since=2026-12")) return [];
    if (cmd.includes("commits?sha=develop")) return [commit("d1", "Hotfix typo"), commit("d2", "Bump version"), commit("o1", "Release fix")];
    // o1 reached develop through someone else's PR (a release back-merge); an open PR does not count
    if (cmd.includes("/commits/o1/pulls") && backMerged) return [{ number: 12, merged_at: "2026-11-10T00:00:00Z", user: { login: "teammate" } }];
    if (cmd.includes("/commits/d2/pulls")) return [{ number: 13, merged_at: null, user: { login: "teammate" } }];
    if (cmd.includes("/commits/r1/pulls")) return [{ merged_at: "2026-11-10T00:00:00Z", user: { login: "JDoe" } }];
    if (cmd.startsWith("api repos/acme/shop/pulls/5/commits")) return [{ sha: "c5a" }];
    if (cmd.includes("/pulls")) return [];
    throw new Error(`unexpected gh call: ${cmd}`);
  };
}

test("repos are discovered from search, with exclusions and manual additions", () => {
  const repos = discover(fakeGh(), cfg, new Date("2026-01-01"));
  const byName = Object.fromEntries(repos.map((r) => [r.name, r]));
  assert.equal(byName["acme/shop"].prs, 2);
  assert.equal(byName["acme/shop"].commits, 1);
  assert.equal(byName["oss-org/lib"].excluded, true);
  assert.equal(byName["acme/manual"].manual, true);
  assert.equal(repos.at(-1)!.name, "oss-org/lib", "excluded repos sort last");
  assert.ok(repoExcluded("acme/legacy-api", { exclude_owners: [], exclude_repos: ["acme/legacy-*"] }));
  assert.ok(!repoExcluded("acme/api", { exclude_owners: [], exclude_repos: ["acme/legacy-*"] }));
});

test("collect queues PRs and direct commits once, without PR commits or PR merges", () => {
  const db = memoryDb();
  const result = collect(fakeGh(), db, cfg, new Date("2026-01-01"));
  assert.equal(result.repos, 3);
  const rows = all(db, "SELECT repo, kind, ref, branch FROM sources ORDER BY kind, ref");
  assert.deepEqual(rows.map((r) => `${r.repo} ${r.kind} ${r.ref} ${r.branch}`), [
    "acme/shop commit d1 main",
    "acme/shop commit d2 develop",
    "acme/shop pr 5 main",
  ]);
  // idempotent: a second run adds nothing
  const again = collect(fakeGh(), db, cfg, new Date("2026-01-01"));
  assert.equal(again.prs + again.commits, 0);
  assert.equal(queueCounts(db).pending, 3);
});

test("a commit that reached a central branch through someone else's PR is not queued", () => {
  const db = memoryDb();
  collect(fakeGh(), db, cfg, new Date("2026-01-01"));
  const refs = all(db, "SELECT ref FROM sources WHERE kind = 'commit'").map((r) => r.ref);
  assert.ok(!refs.includes("o1"), "commit of a teammate's merged PR");
  assert.ok(refs.includes("d1") && refs.includes("d2"), "commits in no merged PR are direct");
});

test("collect skips queued commits the rule now excludes, but never recorded ones", () => {
  const db = memoryDb();
  // an older devlog queued o1 (here: GitHub did not list the PR yet)
  collect(fakeGh([], { backMerged: false }), db, cfg, new Date("2026-01-01"));
  assert.equal(all(db, "SELECT state FROM sources WHERE ref = 'o1'")[0].state, "pending");
  add(db, entry({ repo: "acme/shop" }, { sources: [{ repo: "acme/shop", kind: "commit", ref: "d1" }] }));
  // the next collect skips it with a note, even over a period that no longer lists it
  const result = collect(fakeGh(), db, cfg, new Date("2026-12-01"));
  assert.equal(result.skipped, 1);
  const o1 = all(db, "SELECT state, note FROM sources WHERE ref = 'o1'")[0];
  assert.equal(o1.state, "skipped");
  assert.match(String(o1.note), /PR #12 by teammate/);
  assert.equal(all(db, "SELECT state FROM sources WHERE ref = 'd1'")[0].state, "done");
  assert.equal(all(db, "SELECT state FROM sources WHERE ref = 'd2'")[0].state, "pending");
  assert.equal(collect(fakeGh(), db, cfg, new Date("2026-01-01")).skipped, 0, "skipping is idempotent");
});

test("pr list never asks for commits (GraphQL node limit); PR commits come from REST once per repo", () => {
  const db = memoryDb();
  const calls: string[][] = [];
  const result = collect(fakeGh(calls), db, cfg, new Date("2026-01-01"));
  assert.deepEqual(result.errors, []);
  for (const args of calls.filter((a) => a[0] === "pr" && a[1] === "list")) {
    assert.ok(!args[args.indexOf("--json") + 1].split(",").includes("commits"), args.join(" "));
  }
  assert.equal(calls.filter((a) => a.join(" ").startsWith("api repos/acme/shop/pulls/5/commits")).length, 1);
  assert.ok(!all(db, "SELECT ref FROM sources WHERE kind = 'commit'").some((r) => r.ref === "c5a"), "PR commits are not direct commits");
});

test("already recorded sources stay done when collected again", () => {
  const db = memoryDb();
  add(db, entry({ repo: "acme/shop" }, { sources: [{ repo: "acme/shop", kind: "pr", ref: "5" }] }));
  collect(fakeGh(), db, cfg, new Date("2026-01-01"));
  assert.equal(all(db, "SELECT state FROM sources WHERE kind = 'pr' AND ref = '5'")[0].state, "done");
  assert.equal(queueCounts(db).pending, 2);
});

test("queue tells the agent how to read each source; skip removes it", () => {
  const db = memoryDb();
  collect(fakeGh(), db, cfg, new Date("2026-01-01"));
  const items = queue(db);
  const pr = items.find((s) => s.kind === "pr")!;
  assert.match(pr.read[0], /^gh pr view 5 -R acme\/shop/);
  assert.equal(skip(db, [pr.id], "trivial"), 1);
  assert.equal(skip(db, [pr.id]), 0);
  assert.equal(queueCounts(db).skipped, 1);
});

test("a failing repo is reported without stopping the others", () => {
  const db = memoryDb();
  const gh = fakeGh();
  const failing: Gh = (args) => (args.join(" ").startsWith("pr list -R jdoe/dotfiles") ? (() => { throw new Error("boom"); })() : gh(args));
  const result = collect(failing, db, cfg, new Date("2026-01-01"));
  assert.deepEqual(result.errors.map((e) => e.repo), ["jdoe/dotfiles"]);
  assert.equal(result.prs, 1);
});

test("parseSince understands short periods and dates", () => {
  const day = 86400_000;
  assert.ok(Math.abs(Date.now() - parseSince("2w").valueOf() - 14 * day) < 5000);
  assert.ok(Math.abs(Date.now() - parseSince("6m").valueOf() - 180 * day) < 5000);
  assert.equal(parseSince("2026-03-01").toISOString(), "2026-03-01T00:00:00.000Z");
  assert.throws(() => parseSince("yesterday"));
});
