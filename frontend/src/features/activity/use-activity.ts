import { activitySchema, type Activity, type Area } from "@shipwake/shared";
import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";
import { api, read } from "@/lib/api";

/**
 * The query keys each area's writes make stale. Query keys start with these roots: ["tasks", …] (home, task pages),
 * ["search", …], ["tech", …] (lists, pages, "Where from?", the ignored list), ["repos"], ["setup"], ["collect"] and
 * ["me"] (the totals).
 */
const AREA_KEYS: Record<Area, string[]> = {
  tasks: ["tasks", "search", "tech", "me"],
  techs: ["tech", "tasks", "search", "me"],
  learnings: ["learnings", "tasks", "tech", "search", "me"],
  repos: ["repos", "setup"],
  queue: ["me", "setup", "collect"],
  collect: ["collect", "setup"],
};

/** Invalidate the queries of the areas whose counter moved since the previous answer. */
export function invalidateChanged(client: QueryClient, before: Activity | undefined, after: Activity) {
  if (!before) return;
  const roots = new Set<string>();
  for (const [area, version] of Object.entries(after.counters) as [Area, number][]) {
    if (before.counters[area] !== version) for (const root of AREA_KEYS[area]) roots.add(root);
  }
  for (const root of roots) void client.invalidateQueries({ queryKey: [root] });
}

const ACTIVE_MS = 1000;
const IDLE_MS = 15_000;

/**
 * Live progress by adaptive polling (docs/agents/decisions.md): every second while something happens, every 15 s
 * otherwise; TanStack Query also refetches on window focus and pauses in background tabs.
 */
const activityQuery = queryOptions({
  queryKey: ["activity"],
  queryFn: async ({ client, queryKey }) => {
    const next = await read(api.activity.$get(), activitySchema);
    invalidateChanged(client, client.getQueryData<Activity>(queryKey), next);
    return next;
  },
  staleTime: 0,
  refetchInterval: (query) => (query.state.data?.active ? ACTIVE_MS : IDLE_MS),
  retry: false,
});

export const useActivity = () => useQuery(activityQuery);
