import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CardsSkeleton } from "@/components/cards-skeleton";
import { EmptyState } from "@/components/empty-state";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { useIsOwner } from "@/features/session/use-me";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { recentQuery } from "./queries";
import { TaskCard } from "./task-card";

/** Recent work grouped by week, then repository; "Show older weeks" pages back through `before`. */
export function RecentWork({ before }: { before?: string | undefined }) {
  const owner = useIsOwner();
  const { data, error, isPending, refetch } = useQuery(recentQuery(before));
  if (isPending) return <CardsSkeleton />;
  if (error) return <QueryError error={error} retry={refetch} />;
  if (!data.weeks.length) {
    return (
      <EmptyState
        title={t("home.empty")}
        action={
          owner && (
            <Button asChild variant="outline">
              <Link to="/settings" search={{ step: 6 }}>
                {t("nav.settings")}
              </Link>
            </Button>
          )
        }
      >
        {t("home.empty.lead")}
      </EmptyState>
    );
  }
  return (
    <>
      {data.weeks.map((week) => (
        <section key={week.week} aria-labelledby={`week-${week.week}`} className="flex flex-col gap-4">
          <h2 id={`week-${week.week}`} className="font-heading text-lg font-semibold">
            {t("home.week", { date: fmtDate(week.week) })}
          </h2>
          {week.repos.map((group) => (
            <div key={group.repo} className="flex flex-col gap-2">
              <h3 className="text-sm font-medium break-all text-muted-foreground">{group.repo}</h3>
              <div className="flex flex-col gap-3">
                {group.tasks.map((task) => (
                  <TaskCard key={task.id} task={task} level={4} />
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
      <nav className="flex flex-wrap gap-2">
        {before && (
          <Button asChild variant="ghost">
            <Link to="/" search={{}}>
              {t("home.newest")}
            </Link>
          </Button>
        )}
        {data.next_before && (
          <Button asChild variant="outline">
            <Link to="/" search={{ before: data.next_before }}>
              {t("home.older")}
            </Link>
          </Button>
        )}
      </nav>
    </>
  );
}
