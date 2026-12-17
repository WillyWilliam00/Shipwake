import { profileSchema } from "@devlog/shared";
import { queryOptions } from "@tanstack/react-query";
import { api, read } from "@/lib/api";
import type { Range } from "./period";

// Keys start with "tasks", so the activity poll refetches them when new work is recorded, technologies are merged or
// learnings change.

const period = (r: Range) => ({ ...(r.from ? { from: r.from } : {}), to: r.to });

export const profileQuery = (r: Range) =>
  queryOptions({
    queryKey: ["tasks", "profile", r],
    queryFn: () => read(api.profile.$get({ query: period(r) }), profileSchema),
  });
