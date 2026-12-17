import {
  collectJobSchema,
  configSchema,
  discoveredRepoSchema,
  installResultSchema,
  setupSchema,
  type ConfigPatch,
} from "@shipwake/shared";
import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";
import { api, read } from "@/lib/api";
import { t } from "@/lib/i18n";
import { invalidate, optimistic, patch } from "@/lib/optimistic";

/** Owner: everything the setup and settings pages show. */
export const setupQuery = queryOptions({
  queryKey: ["setup"],
  queryFn: () => read(api.setup.$get(), setupSchema),
});

type Setup = z.infer<typeof setupSchema>;

/** The repositories the chosen account worked on in the last 12 months (GitHub search, cached by the server). */
export const discoverQuery = (githubUser: string) =>
  queryOptions({
    queryKey: ["setup", "discover", githubUser],
    queryFn: () =>
      read(api.setup.discover.$post({ json: { months: 12 } }), z.object({ repos: z.array(discoveredRepoSchema) })),
    enabled: githubUser !== "",
    staleTime: 5 * 60_000,
    retry: false,
  });

/** Owner: save configuration fields; the page shows them at once. */
export function useSaveConfig() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (json: ConfigPatch) => read(api.config.$patch({ json }), configSchema),
    ...optimistic(client, (json: ConfigPatch) => [
      patch<Setup>(["setup"], (data) => (data.config ? { ...data, config: { ...data.config, ...json } } : data)),
    ]),
    onSuccess: () => toast.success(t("common.saved")),
    onSettled: () => invalidate(client, ["setup", "repos", "me", "update"]),
  });
}

/** Owner: install (or refresh) the product skills for the agents found. */
export function useInstallSkills() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => read(api.skills.install.$post(), installResultSchema),
    onSuccess: () => toast.success(t("setup.skills.installed.toast")),
    onError: (e) => toast.error(e.message),
    onSettled: () => invalidate(client, ["setup"]),
  });
}

/** Owner: collect from GitHub (the last `months`, or the last day). Progress comes through the activity polling. */
export function useStartCollect() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (months?: number) => read(api.collect.$post({ json: months ? { months } : {} }), collectJobSchema),
    onSuccess: (job) =>
      job.result
        ? toast.success(
            t("setup.history.collected", { prs: job.result.prs, commits: job.result.commits, repos: job.result.repos }),
          )
        : toast.info(t("setup.history.started")),
    onError: (e) => toast.error(e.message),
    onSettled: () => invalidate(client, ["activity", "setup", "collect"]),
  });
}
