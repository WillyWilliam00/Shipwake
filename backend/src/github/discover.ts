// Which repositories the user worked on: GitHub search (contributionsCollection is empty for most organization
// repositories), never paging through every hit.
import type { Config, DiscoveredRepo } from "@shipwake/shared";
import { z } from "zod";
import { repoExcluded } from "../system/config.ts";
import type { Gh } from "./gh.ts";

export const day = (d: Date) => d.toISOString().slice(0, 10);

const searchSchema = z.object({
  total_count: z.number().optional(),
  items: z
    .array(
      z.object({
        repository_url: z.string().optional(),
        repository: z.object({ full_name: z.string() }).optional(),
      }),
    )
    .default([]),
});
type SearchItem = z.infer<typeof searchSchema>["items"][number];

/**
 * Repos with a search hit, with hit counts: one search of 100 results, then the same search excluding the repos
 * already seen (`-repo:a/b`), until nothing new turns up. Counts are exact when a round returned all of its results;
 * otherwise (only if `exactCounts`) one `repo:` search per repo gets `total_count`, else they are lower bounds.
 */
function searchRepos(
  gh: Gh,
  kind: "issues" | "commits",
  query: string,
  repoOf: (item: SearchItem) => string,
  exactCounts: boolean,
): Map<string, number> {
  const counts = new Map<string, number>();
  const unsure: string[] = [];
  for (;;) {
    const q = [query, ...[...counts.keys()].map((r) => `-repo:${r}`)].join(" ");
    const res = searchSchema.parse(gh(["api", "-X", "GET", `search/${kind}`, "-f", `q=${q}`, "-f", "per_page=100"]));
    const round = new Map<string, number>();
    for (const item of res.items) {
      const repo = repoOf(item);
      if (repo && !counts.has(repo)) round.set(repo, (round.get(repo) ?? 0) + 1);
    }
    for (const [repo, n] of round) counts.set(repo, n);
    const complete = (res.total_count ?? 0) <= res.items.length;
    if (!complete) unsure.push(...round.keys());
    if (complete || round.size === 0) break;
  }
  if (exactCounts) {
    for (const repo of unsure) {
      const res = searchSchema.parse(
        gh(["api", "-X", "GET", `search/${kind}`, "-f", `q=${query} repo:${repo}`, "-f", "per_page=1"]),
      );
      counts.set(repo, res.total_count ?? counts.get(repo) ?? 0);
    }
  }
  return counts;
}

/** Repos where the user merged PRs or authored commits since `since`, plus manual additions. */
export function discover(gh: Gh, cfg: Config, since: Date, { exactCounts = true } = {}): DiscoveredRepo[] {
  const user = cfg.github_user;
  const found = new Map<string, DiscoveredRepo>();
  const entry = (name: string) => {
    const r = found.get(name) ?? { name, prs: 0, commits: 0, excluded: false, manual: false };
    found.set(name, r);
    return r;
  };
  const prs = searchRepos(
    gh,
    "issues",
    `author:${user} type:pr is:merged merged:>=${day(since)}`,
    (pr) => (pr.repository_url ?? "").split("/repos/")[1] ?? "",
    exactCounts,
  );
  for (const [name, n] of prs) entry(name).prs = n;
  const commits = searchRepos(
    gh,
    "commits",
    `author:${user} author-date:>=${day(since)}`,
    (c) => c.repository?.full_name ?? "",
    exactCounts,
  );
  for (const [name, n] of commits) entry(name).commits = n;
  for (const name of cfg.include_repos) entry(name).manual = true;
  for (const r of found.values()) r.excluded = !r.manual && repoExcluded(r.name, cfg);
  return [...found.values()].sort(
    (a, b) =>
      Number(a.excluded) - Number(b.excluded) ||
      b.prs + b.commits - (a.prs + a.commits) ||
      a.name.localeCompare(b.name),
  );
}
