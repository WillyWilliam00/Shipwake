import { dayWorkSchema, heatmapSchema, profileSchema, techProfileSchema, type ActivityFilter } from "@shipwake/shared";
import { queryOptions } from "@tanstack/react-query";
import { api, read } from "@/lib/api";
import type { Range } from "./period";

// Keys start with "tasks" (or "tech" for a technology's usage), so the activity poll refetches them when new work is
// recorded, technologies are merged or learnings change.

const period = (r: Range) => ({ ...(r.from ? { from: r.from } : {}), to: r.to });
const filters = (f: ActivityFilter) => ({
  ...(f.repo ? { repo: f.repo } : {}),
  ...(f.tech ? { tech: String(f.tech) } : {}),
});

export const profileQuery = (r: Range) =>
  queryOptions({
    queryKey: ["tasks", "profile", r],
    queryFn: () => read(api.profile.$get({ query: period(r) }), profileSchema),
  });

export const heatmapQuery = (r: Range, by: "tasks" | "sources", f: ActivityFilter) =>
  queryOptions({
    queryKey: ["tasks", "heatmap", r, by, f],
    queryFn: () => read(api.activity.heatmap.$get({ query: { ...period(r), by, ...filters(f) } }), heatmapSchema),
  });

export const dayWorkQuery = (date: string, f: ActivityFilter) =>
  queryOptions({
    queryKey: ["tasks", "day", date, f],
    queryFn: () => read(api.activity.days[":date"].$get({ param: { date }, query: filters(f) }), dayWorkSchema),
  });

/** A technology over time; `year` limits it to that calendar year, as the technology page does. */
export const techUsageQuery = (id: number, year?: number) =>
  queryOptions({
    queryKey: ["tech", "usage", id, year ?? null],
    queryFn: () =>
      read(
        api.technologies[":id"].usage.$get({
          param: { id: String(id) },
          query: year ? { from: `${year}-01-01`, to: `${year}-12-31` } : {},
        }),
        techProfileSchema,
      ),
  });
