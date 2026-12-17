import {
  ignoredListSchema,
  ignoreResultSchema,
  mergedSchema,
  reviewedSchema,
  techDetailSchema,
  techListSchema,
  techOriginsSchema,
  unignoreResultSchema,
  type TechSummary,
} from "@shipwake/shared";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, read } from "@/lib/api";
import { t } from "@/lib/i18n";
import { invalidate, optimistic, patch } from "@/lib/optimistic";

type TechList = { technologies: TechSummary[]; kinds: string[] };

export const techListQuery = queryOptions({
  queryKey: ["tech", "list"],
  queryFn: () => read(api.technologies.$get({ query: {} }), techListSchema),
});

export const techQuery = (id: number, year?: number) =>
  queryOptions({
    queryKey: ["tech", "detail", id, year ?? null],
    queryFn: () =>
      read(
        api.technologies[":id"].$get({ param: { id: String(id) }, query: year ? { year: String(year) } : {} }),
        techDetailSchema,
      ),
  });

/** "Where from?": the tasks and learnings tagged with it, with their PRs and commits. */
export const techOriginsQuery = (id: number) =>
  queryOptions({
    queryKey: ["tech", "origins", id],
    queryFn: () => read(api.technologies[":id"].sources.$get({ param: { id: String(id) } }), techOriginsSchema),
  });

export const ignoredQuery = queryOptions({
  queryKey: ["tech", "ignored"],
  queryFn: () => read(api.technologies.ignored.$get(), ignoredListSchema),
});

/** Technologies change tasks, learnings, search and the totals too. */
const STALE = ["tech", "tasks", "search", "me"];

const listPatch = (update: (list: TechSummary[]) => TechSummary[]) =>
  patch<TechList>(["tech", "list"], (data) => ({ ...data, technologies: update(data.technologies) }));

type Named = Pick<TechSummary, "id" | "name">;

/** Owner: keep a new technology (it leaves the review list at once). */
export function useKeepTech() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (tech: Named) =>
      read(api.technologies[":id"].review.$post({ param: { id: String(tech.id) }, json: {} }), reviewedSchema),
    ...optimistic(client, (tech: Named) => [
      listPatch((list) => list.map((x) => (x.id === tech.id ? { ...x, is_new: false } : x))),
    ]),
    onSuccess: (r) => toast.success(t("tech.reviewed", { name: r.reviewed })),
    onSettled: () => invalidate(client, STALE),
  });
}

/** Owner: merge a technology into another; it becomes one of the target's aliases. */
export function useMergeTech() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ tech, into }: { tech: Named; into: number }) =>
      read(api.technologies[":id"].merge.$post({ param: { id: String(tech.id) }, json: { into } }), mergedSchema),
    ...optimistic(client, ({ tech }: { tech: Named }) => [listPatch((list) => list.filter((x) => x.id !== tech.id))]),
    onSuccess: (r) => toast.success(t("merge.done", { merged: r.merged, into: r.into })),
    onSettled: () => invalidate(client, STALE),
  });
}

/** Owner: "Not a technology": unlinked everywhere, deleted, and dropped from later entries. */
export function useIgnoreTech() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (tech: Named) =>
      read(api.technologies.ignored.$post({ json: { name: tech.name } }), ignoreResultSchema),
    ...optimistic(client, (tech: Named) => [listPatch((list) => list.filter((x) => x.id !== tech.id))]),
    onSuccess: (r) => toast.success(t("tech.ignore.done", { name: r.ignored })),
    onSettled: () => invalidate(client, STALE),
  });
}

/** Owner: let an ignored name be a technology again. */
export function useUnignoreTech() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (name: string) =>
      read(api.technologies.ignored[":name"].$delete({ param: { name } }), unignoreResultSchema),
    ...optimistic(client, (name: string) => [
      patch<{ ignored: { name: string }[] }>(["tech", "ignored"], (data) => ({
        ...data,
        ignored: data.ignored.filter((x) => x.name !== name),
      })),
    ]),
    onSuccess: (r) => toast.success(t("tech.unignore.done", { name: r.unignored })),
    onSettled: () => invalidate(client, STALE),
  });
}
