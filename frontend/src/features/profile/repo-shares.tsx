import type { Profile } from "@shipwake/shared";
import { Progress } from "@/components/ui/progress";
import { t } from "@/lib/i18n";

/** Share of the period's tasks by repository, as a list of labelled bars. */
export function RepoShares({ repos, tasks }: { repos: Profile["repos"]; tasks: number }) {
  if (!repos.length) return null;
  // a task belongs to one repository, so the shares add up to the period's tasks
  const percent = (n: number) => (tasks ? Math.round((n / tasks) * 100) : 0);
  return (
    <section aria-labelledby="profile-repos" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 id="profile-repos" className="font-heading text-lg font-semibold">
          {t("profile.repos")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("profile.repos.lead")}</p>
      </div>
      <ul className="flex flex-col gap-3">
        {repos.map((r) => {
          const label = t("profile.repos.share", { count: r.tasks, percent: percent(r.tasks) });
          return (
            <li key={r.repo} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                <span className="font-mono break-all">{r.repo}</span>
                <span className="text-muted-foreground tabular-nums">{label}</span>
              </div>
              <Progress value={percent(r.tasks)} aria-label={`${r.repo}: ${label}`} className="h-2" />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
