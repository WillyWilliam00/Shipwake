import { searchResponseSchema } from "@shipwake/shared";
import { keepPreviousData, queryOptions } from "@tanstack/react-query";
import { api, read } from "@/lib/api";

/** Full-text search over tasks and learnings (technology aliases expand on the server). */
export const searchQuery = (q: string, limit?: number) =>
  queryOptions({
    queryKey: ["search", q, limit ?? null],
    queryFn: () => read(api.search.$get({ query: limit ? { q, limit: String(limit) } : { q } }), searchResponseSchema),
    enabled: q.trim().length > 0,
    // keep the previous results on screen while the next keystroke's arrive
    placeholderData: keepPreviousData,
  });
