import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { QueryError } from "@/components/query-error";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtDate, fmtMonth, fmtMonthYear } from "@/lib/format";
import { t } from "@/lib/i18n";
import { CountBars } from "./bar-chart";
import { techUsageQuery } from "./queries";

/**
 * On a technology's page: when it was first and last used, tasks per month (a chart, and the same as a table for
 * screen readers) and the technologies most often used with it. `year`: the page's year filter.
 */
export function TechProfile({ id, year }: { id: number; year?: number | undefined }) {
  const { data, error, isPending, refetch } = useQuery(techUsageQuery(id, year));
  return (
    <section aria-labelledby="tech-usage" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="tech-usage" className="font-heading text-lg font-semibold">
          {t("techusage.title")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {year ? t("techusage.lead.year", { year }) : t("techusage.lead.all")}
        </p>
      </div>
      {isPending ? (
        <Skeleton role="status" aria-label={t("loading")} className="h-48 w-full" />
      ) : error ? (
        <QueryError error={error} retry={refetch} />
      ) : !data.first_used ? (
        <p className="text-sm text-muted-foreground">{t("techusage.never")}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(
              [
                ["techusage.first", fmtDate(data.first_used)],
                ["techusage.last", fmtDate(data.last_used)],
                ["techusage.tasks", data.tasks],
                ["techusage.learnings", data.learnings],
              ] as const
            ).map(([key, value]) => (
              <div key={key} className="flex flex-col gap-1 rounded-xl p-3 ring-1 ring-foreground/10">
                <dt className="text-sm text-muted-foreground">{t(key)}</dt>
                <dd className="font-heading text-lg font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {data.months.length > 0 && (
            <figure className="flex flex-col gap-2">
              <figcaption className="text-sm font-medium">{t("techusage.months")}</figcaption>
              <CountBars
                label={t("techusage.tasks")}
                data={data.months.map((m) => ({
                  name: data.months.length > 12 ? fmtMonthYear(m.month) : fmtMonth(m.month),
                  value: m.tasks,
                }))}
                className="h-48"
              />
              <table className="sr-only">
                <caption>{t("techusage.months")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("techusage.month")}</th>
                    <th scope="col">{t("techusage.tasks")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.months.map((m) => (
                    <tr key={m.month}>
                      <th scope="row">{fmtMonthYear(m.month)}</th>
                      <td>{m.tasks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </figure>
          )}
          <div className="flex flex-col gap-2">
            <h3 className="font-heading text-base font-semibold">{t("techusage.related")}</h3>
            {data.related.length ? (
              <ul aria-label={t("techusage.related")} className="flex flex-wrap gap-2">
                {data.related.map((r) => (
                  <li key={r.id}>
                    <Badge asChild variant="outline">
                      <Link to="/tech/$id" params={{ id: String(r.id) }} search={{}}>
                        {r.name}
                        <span className="text-muted-foreground">
                          {t("techusage.related.count", { count: r.tasks })}
                        </span>
                      </Link>
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">{t("techusage.related.none")}</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
