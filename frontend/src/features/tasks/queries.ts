import { editResultSchema, recentSchema, taskDetailSchema, type taskPatchSchema } from "@shipwake/shared";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { z } from "zod";
import { api, read } from "@/lib/api";
import { t } from "@/lib/i18n";
import { invalidate } from "@/lib/optimistic";

/** The home page: tasks of the recent weeks, grouped by week and repository; `before` pages back. */
export const recentQuery = (before?: string) =>
  queryOptions({
    queryKey: ["tasks", "recent", before ?? null],
    queryFn: () => read(api.tasks.recent.$get({ query: before ? { before } : {} }), recentSchema),
  });

export const taskQuery = (id: number) =>
  queryOptions({
    queryKey: ["tasks", "detail", id],
    queryFn: () => read(api.tasks[":id"].$get({ param: { id: String(id) } }), taskDetailSchema),
  });

/** Owner: change a task's text, keywords and technologies (lists replace the current ones). */
export function useEditTask(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (json: z.input<typeof taskPatchSchema>) =>
      read(api.tasks[":id"].$patch({ param: { id: String(id) }, json }), editResultSchema),
    onSuccess: () => toast.success(t("task.saved")),
    onSettled: () => invalidate(client, ["tasks", "tech", "search"]),
  });
}
