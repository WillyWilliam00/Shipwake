import { configPatchSchema, type DiscoveredRepo } from "@shipwake/shared";
import { useQuery } from "@tanstack/react-query";
import { CardsSkeleton } from "@/components/cards-skeleton";
import { QueryError } from "@/components/query-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { RepoApprovals } from "@/features/repos/repo-approvals";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ChipEditor } from "./chip-editor";
import { discoverQuery, useSaveConfig } from "./queries";
import type { SetupData } from "./setup-wizard";
import { StepPanel, StepSection } from "./step-panel";

/** Repositories found on GitHub, approval of new ones, exclusions and manual additions. */
export function StepRepos({ data }: { data: SetupData }) {
  const cfg = data.config;
  const save = useSaveConfig();
  const found = useQuery(discoverQuery(cfg.github_user));

  // excluding drops a manual addition; including a repository of an excluded owner adds it manually
  function toggle(repo: DiscoveredRepo) {
    if (repo.excluded) {
      const owner = repo.name.split("/")[0] ?? "";
      save.mutate({
        exclude_repos: cfg.exclude_repos.filter((p) => p !== repo.name),
        include_repos: cfg.exclude_owners.includes(owner) ? [...cfg.include_repos, repo.name] : cfg.include_repos,
      });
    } else {
      save.mutate({
        include_repos: cfg.include_repos.filter((p) => p !== repo.name),
        exclude_repos: [...cfg.exclude_repos, repo.name],
      });
    }
  }

  return (
    <StepPanel title={t("setup.step.repos")} lead={t("setup.repos.lead")}>
      <RepoApprovals asHeading />
      <div>
        <Button onClick={() => void found.refetch()} disabled={!cfg.github_user || found.isFetching}>
          {t("setup.repos.find")}
        </Button>
      </div>
      <p role="status" className="text-sm text-muted-foreground">
        {found.isFetching ? t("setup.repos.finding") : ""}
      </p>
      {found.error && <QueryError error={found.error} retry={found.refetch} />}
      {found.isPending && found.isFetching && <CardsSkeleton count={2} />}
      {found.data && (
        <StepSection title={t("setup.repos.found")}>
          <ul className="flex flex-col divide-y rounded-lg border">
            {found.data.repos.map((repo) => (
              <li key={repo.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className={cn("flex min-w-0 flex-col", repo.excluded && "text-muted-foreground")}>
                  <span className="font-mono text-sm break-all">
                    {repo.excluded ? <s>{repo.name}</s> : repo.name}{" "}
                    {repo.excluded && <Badge variant="outline">{t("setup.repos.excluded")}</Badge>}
                    {repo.manual && <Badge variant="secondary">{t("setup.repos.manual")}</Badge>}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t("setup.repos.counts", { prs: repo.prs, commits: repo.commits })}
                  </span>
                </span>
                <Button size="sm" variant="outline" onClick={() => toggle(repo)}>
                  {t(repo.excluded ? "setup.repos.include" : "setup.repos.exclude")}
                </Button>
              </li>
            ))}
          </ul>
        </StepSection>
      )}
      <StepSection title={t("setup.repos.exclusions")}>
        <ChipEditor
          id="exclusions"
          label={t("setup.repos.exclusions")}
          hint={t("setup.repos.exclusions.hint")}
          placeholder="acme  or  acme/legacy-*"
          items={[...cfg.exclude_owners, ...cfg.exclude_repos]}
          schema={configPatchSchema.shape.exclude_repos.unwrap()}
          onChange={(items) =>
            save.mutate({
              exclude_owners: items.filter((x) => !x.includes("/")),
              exclude_repos: items.filter((x) => x.includes("/")),
            })
          }
        />
      </StepSection>
      <StepSection title={t("setup.repos.additions")}>
        <ChipEditor
          id="additions"
          label={t("setup.repos.additions")}
          hint={t("setup.repos.additions.hint")}
          placeholder="owner/name"
          items={cfg.include_repos}
          schema={configPatchSchema.shape.include_repos.unwrap()}
          onChange={(items) => save.mutate({ include_repos: items })}
        />
      </StepSection>
    </StepPanel>
  );
}
