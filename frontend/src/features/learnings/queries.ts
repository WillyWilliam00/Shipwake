import {
  deletedLearningSchema,
  editResultSchema,
  type learningPatchSchema,
  type Learning,
  type TaskDetail,
  type TechDetail,
} from "@shipwake/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { z } from "zod";
import { api, read } from "@/lib/api";
import { t } from "@/lib/i18n";
import { invalidate, optimistic, patch } from "@/lib/optimistic";

/** What a learning change makes stale: its task's page, technology pages and search. */
const STALE = ["tasks", "tech", "search", "me"];

/** Owner: change a learning's title, text, keywords and technologies. */
export function useEditLearning(id: number) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (json: z.input<typeof learningPatchSchema>) =>
      read(api.learnings[":id"].$patch({ param: { id: String(id) }, json }), editResultSchema),
    onSuccess: () => toast.success(t("learning.saved")),
    onSettled: () => invalidate(client, STALE),
  });
}

const without = (list: Learning[], id: number) => list.filter((l) => l.id !== id);

/** Owner: delete a learning. It disappears at once from the pages showing it, and comes back if the server refuses. */
export function useDeleteLearning() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (learning: Pick<Learning, "id" | "title">) =>
      read(api.learnings[":id"].$delete({ param: { id: String(learning.id) } }), deletedLearningSchema),
    ...optimistic(client, (learning: Pick<Learning, "id">) => [
      patch<TaskDetail>(["tasks", "detail"], (task) => ({ ...task, learnings: without(task.learnings, learning.id) })),
      patch<TechDetail>(["tech", "detail"], (tech) => ({ ...tech, learnings: without(tech.learnings, learning.id) })),
    ]),
    onSuccess: (result) => toast.success(t("learning.deleted", { title: result.title })),
    onSettled: () => invalidate(client, STALE),
  });
}
