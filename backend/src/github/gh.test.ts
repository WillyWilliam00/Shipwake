import { describe, expect, it } from "vitest";
import { defaultConfig } from "../system/config.ts";
import { discover } from "./discover.ts";
import { makeGh, type Gh, type GhRun } from "./gh.ts";

/** A scripted raw gh run: answers in order, records the calls. */
function scriptedRun(answers: { status: number; stdout?: string; stderr?: string }[], calls: string[][] = []): GhRun {
  return (args) => {
    calls.push(args);
    const a = answers.shift();
    if (!a) throw new Error(`unexpected gh call: ${args.join(" ")}`);
    return { status: a.status, stdout: a.stdout ?? "", stderr: a.stderr ?? "" };
  };
}
const http = (status: number, headers: Record<string, string>, body: unknown) =>
  `HTTP/2.0 ${status} X\r\n${Object.entries(headers)
    .map(([k, v]) => `${k}: ${v}\r\n`)
    .join("")}\r\n${JSON.stringify(body)}`;
const clock = () => {
  let t = 1_000_000;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => t,
    sleep: (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
  };
};
const quiet = () => {};

describe("gh wrapper", () => {
  it("waits on a rate limit (retry-after, else 60 s doubling) and retries", () => {
    const c = clock();
    const logs: string[] = [];
    const calls: string[][] = [];
    const secondary = {
      message: "You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
    };
    const gh = makeGh("", {
      ...c,
      log: (l) => logs.push(l),
      run: scriptedRun(
        [
          {
            status: 1,
            stdout: http(403, { "Retry-After": "30" }, secondary),
            stderr: "gh: You have exceeded a secondary rate limit (HTTP 403)",
          },
          { status: 0, stdout: http(200, {}, { ok: 1 }) },
          { status: 1, stderr: "HTTP 403: You have exceeded a secondary rate limit." },
          { status: 1, stderr: "HTTP 429: Too Many Requests" },
          { status: 0, stdout: "[1]\n" },
        ],
        calls,
      ),
    });
    expect(gh(["api", "repos/acme/shop/commits/x/pulls"])).toEqual({ ok: 1 });
    expect(calls[0].slice(0, 2)).toEqual(["api", "-i"]);
    expect(gh(["api", "repos/acme/shop/branches", "--paginate"])).toEqual([1]);
    expect(c.sleeps).toEqual([30_000, 60_000, 120_000]);
    expect(logs).toEqual([
      "GitHub rate limit, waiting 30 s…",
      "GitHub rate limit, waiting 60 s…",
      "GitHub rate limit, waiting 120 s…",
    ]);
  });

  it("waits for the primary limit's reset, and gives up after about 5 minutes of waiting", () => {
    const c = clock();
    const reset = String((1_000_000 + 10_000) / 1000);
    const gh = makeGh("", {
      ...c,
      log: quiet,
      run: scriptedRun([
        {
          status: 1,
          stdout: http(
            403,
            { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": reset },
            { message: "API rate limit exceeded for user" },
          ),
          stderr: "gh: API rate limit exceeded (HTTP 403)",
        },
        { status: 0, stdout: http(200, {}, []) },
      ]),
    });
    gh(["api", "search/commits"]);
    expect(c.sleeps).toEqual([11_000]);
    const c2 = clock();
    const limited = { status: 1, stderr: "HTTP 403: You have exceeded a secondary rate limit." };
    const always = makeGh("", { ...c2, log: quiet, run: scriptedRun(Array<typeof limited>(10).fill(limited)) });
    expect(() => always(["pr", "list"])).toThrow(/secondary rate limit/);
    expect(c2.sleeps).toEqual([60_000, 120_000, 120_000]);
  });

  it("does not retry other errors", () => {
    const c = clock();
    const calls: string[][] = [];
    const gh = makeGh("", {
      ...c,
      log: quiet,
      run: scriptedRun(
        [
          {
            status: 1,
            stdout: http(403, {}, { message: "Resource not accessible by integration" }),
            stderr: "gh: Resource not accessible by integration (HTTP 403)",
          },
          { status: 1, stderr: "GraphQL: Could not resolve to a Repository" },
        ],
        calls,
      ),
    });
    expect(() => gh(["api", "repos/acme/secret/branches"])).toThrow(/Resource not accessible/);
    expect(() => gh(["pr", "list", "-R", "acme/gone"])).toThrow(/Could not resolve/);
    expect(calls).toHaveLength(2);
    expect(c.sleeps).toEqual([]);
  });

  it("spaces consecutive search calls; other calls are not", () => {
    const c = clock();
    const ok = { status: 0, stdout: http(200, {}, {}) };
    const gh = makeGh("", { ...c, log: quiet, searchIntervalMs: 2000, run: scriptedRun([ok, ok, ok, ok]) });
    gh(["api", "-X", "GET", "search/commits"]);
    gh(["api", "repos/acme/shop"]);
    gh(["api", "repos/acme/shop"]);
    gh(["api", "-X", "GET", "search/issues"]);
    expect(c.sleeps).toEqual([2000]);
  });
});

describe("discovery", () => {
  const cfg = { ...defaultConfig(), github_user: "jdoe", exclude_owners: ["oss-org"], include_repos: ["acme/manual"] };

  it("finds every repo with a few searches, excluding the repos already seen", () => {
    // 250 commits in 3 repos and 120 PRs in 2 repos: paging would take 3 + 2 calls of 100 and still miss repos
    const commits = [
      ...Array<string>(200).fill("acme/shop"),
      ...Array<string>(40).fill("acme/api"),
      ...Array<string>(10).fill("jdoe/dotfiles"),
    ];
    const prs = [...Array<string>(110).fill("acme/shop"), ...Array<string>(10).fill("oss-org/lib")];
    const calls: string[][] = [];
    const gh: Gh = (args) => {
      calls.push(args);
      const kind = args[3];
      const q = args[args.indexOf("-f") + 1].slice(2);
      const perPage = Number(args.at(-1)!.split("=")[1]);
      const only = /(?:^| )repo:(\S+)/.exec(q)?.[1];
      const without = [...q.matchAll(/-repo:(\S+)/g)].map((m) => m[1]);
      const hits = (kind === "search/commits" ? commits : prs).filter((r) =>
        only ? r === only : !without.includes(r),
      );
      const items = hits
        .slice(0, perPage)
        .map((r) =>
          kind === "search/commits"
            ? { repository: { full_name: r } }
            : { repository_url: `https://api.github.com/repos/${r}` },
        );
      return { total_count: hits.length, items };
    };
    const repos = discover(gh, cfg, new Date("2026-03-01"));
    const byName = Object.fromEntries(repos.map((r) => [r.name, r]));
    expect([byName["acme/shop"].commits, byName["acme/api"].commits, byName["jdoe/dotfiles"].commits]).toEqual([
      200, 40, 10,
    ]);
    expect([byName["acme/shop"].prs, byName["oss-org/lib"].prs]).toEqual([110, 10]);
    expect(byName["oss-org/lib"].excluded).toBe(true);
    expect(byName["acme/manual"].manual).toBe(true);
    expect(repos.at(-1)!.name).toBe("oss-org/lib");
    // commits: round 1 (shop only), round 2 (api + dotfiles, complete), 1 exact count for shop; PRs: 2 rounds + 1 count
    expect(calls).toHaveLength(6);
    expect(calls[1][calls[1].indexOf("-f") + 1]).toMatch(/merged:>=2026-03-01 -repo:acme\/shop$/);
    calls.length = 0;
    discover(gh, cfg, new Date("2026-03-01"), { exactCounts: false });
    expect(calls).toHaveLength(4);
  });
});
