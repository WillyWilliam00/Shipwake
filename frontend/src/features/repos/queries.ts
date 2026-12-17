import { repoDecisionSchema, repoListSchema, type RepoInfo } from "@shipwake/shared";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, read } from "@/lib/api";
import { t } from "@/lib/i18n";
import { invalidate, optimistic, patch } from "@/lib/optimistic";

/** Owner: repositories and their approval state. */
export const reposQuery = queryOptions({
  queryKey: ["repos"],
  queryFn: () => read(api.repos.$get(), repoListSchema),
});

type Decision = { name: string; action: "approve" | "exclude" };

/** Owner: keep or exclude a repository collect found. It leaves the list at once; a refusal puts it back. */
export function useDecideRepo() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ name, action }: Decision) => {
      const [owner = "", repo = ""] = name.split("/");
      const param = { param: { owner, name: repo } };
      const route = api.repos[":owner"][":name"];
      return read(action === "approve" ? route.approve.$post(param) : route.exclude.$post(param), repoDecisionSchema);
    },
    ...optimistic(client, ({ name, action }: Decision) => [
      patch<{ repos: RepoInfo[] }>(["repos"], (data) => ({
        repos: data.repos.map((r) =>
          r.name === name ? { ...r, state: action === "approve" ? ("approved" as const) : ("excluded" as const) } : r,
        ),
      })),
    ]),
    onSuccess: (r) => toast.success(t(r.state === "approved" ? "repos.kept" : "repos.excluded", { name: r.repo })),
    onSettled: () => invalidate(client, ["repos", "setup", "me"]),
  });
}
