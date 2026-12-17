import { useQuery } from "@tanstack/react-query";
import { EmptyState } from "@/components/empty-state";
import { PageHeading } from "@/components/page-heading";
import { QueryError } from "@/components/query-error";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Activity } from "./activity";
import { PeriodPicker } from "./period-picker";
import { rangeOf, type ProfileSearch } from "./period";
import { profileQuery } from "./queries";
import { RepoShares } from "./repo-shares";
import { TechUsage } from "./tech-usage";
import { Totals } from "./totals";

/** "Your profile": what the recorded work of a period says, all of it in the URL (period, filters, selected day). */
export function ProfilePage({
  search,
  onChange,
  today,
}: {
  search: ProfileSearch;
  onChange: (next: Partial<ProfileSearch>) => void;
  /** For tests: the day presets count back from. */
  today?: Date;
}) {
  const range = rangeOf(search, today);
  const { data, error, isPending, refetch } = useQuery(profileQuery(range));
  const lead = range.from
    ? t("profile.range", { from: fmtDate(range.from), to: fmtDate(range.to) })
    : t("profile.range.all", { to: fmtDate(range.to) });
  return (
    <>
      <PageHeading title={t("profile.title")}>
        <p className="text-sm text-muted-foreground">{t("profile.lead", { range: lead })}</p>
      </PageHeading>
      <PeriodPicker
        key={`${search.from ?? ""}-${search.to ?? ""}`}
        search={search}
        range={range}
        // a new period keeps the filters but not the selected day
        onChange={(next) => onChange({ ...next, day: undefined })}
      />
      {isPending ? (
        <ProfileSkeleton />
      ) : error ? (
        <QueryError error={error} retry={refetch} />
      ) : data.totals.tasks === 0 && data.totals.learnings === 0 ? (
        <EmptyState title={t("profile.empty")}>{t("profile.empty.lead")}</EmptyState>
      ) : (
        <>
          <Totals totals={data.totals} previous={data.previous_totals} />
          <Activity range={range} search={search} profile={data} onChange={onChange} />
          <TechUsage technologies={data.technologies} />
          <RepoShares repos={data.repos} tasks={data.totals.tasks} />
        </>
      )}
    </>
  );
}

function ProfileSkeleton() {
  return (
    <div role="status" aria-label={t("loading")} className="flex flex-col gap-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-24" />
        ))}
      </div>
      <Skeleton className="h-44" />
      <Skeleton className="h-64" />
    </div>
  );
}
