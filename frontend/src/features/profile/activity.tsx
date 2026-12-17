import type { Profile } from "@shipwake/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { XIcon } from "lucide-react";
import { Ticket } from "@/components/meta";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { fmtDayLong } from "@/lib/format";
import { t } from "@/lib/i18n";
import { Heatmap } from "./heatmap";
import type { ProfileSearch, Range } from "./period";
import { dayWorkQuery, heatmapQuery } from "./queries";

type ActivitySearch = Pick<ProfileSearch, "by" | "repo" | "tech" | "day">;
const ALL = "all";

/** The heatmap of the period with its metric and filters, and the work of the selected day. */
export function Activity({
  range,
  search,
  profile,
  onChange,
}: {
  range: Range;
  search: ActivitySearch;
  profile: Profile;
  onChange: (next: Partial<ActivitySearch>) => void;
}) {
  const filters = { repo: search.repo, tech: search.tech };
  const { data, error, isPending, refetch } = useQuery(heatmapQuery(range, search.by, filters));
  const repos = profile.repos.map((r) => r.repo);
  if (search.repo && !repos.includes(search.repo)) repos.push(search.repo);
  const techs = profile.technologies.filter((x) => x.tasks > 0 || x.id === search.tech);
  techs.sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section aria-labelledby="profile-activity" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="profile-activity" className="font-heading text-lg font-semibold">
          {t("profile.activity")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("profile.activity.lead")}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field>
          <FieldLabel id="activity-by">{t("profile.activity.by")}</FieldLabel>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-labelledby="activity-by"
            value={search.by}
            onValueChange={(v) => v && onChange({ by: v as ActivitySearch["by"] })}
          >
            <ToggleGroupItem value="tasks">{t("profile.activity.by.tasks")}</ToggleGroupItem>
            <ToggleGroupItem value="sources">{t("profile.activity.by.sources")}</ToggleGroupItem>
          </ToggleGroup>
        </Field>
        <Field>
          <FieldLabel htmlFor="activity-repo">{t("profile.activity.repo")}</FieldLabel>
          <Select value={search.repo ?? ALL} onValueChange={(v) => onChange({ repo: v === ALL ? undefined : v })}>
            <SelectTrigger id="activity-repo" className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={ALL}>{t("profile.activity.all.repos")}</SelectItem>
                {repos.map((r) => (
                  <SelectItem key={r} value={r}>
                    {r}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="activity-tech">{t("profile.activity.tech")}</FieldLabel>
          <Select
            value={search.tech ? String(search.tech) : ALL}
            onValueChange={(v) => onChange({ tech: v === ALL ? undefined : Number(v) })}
          >
            <SelectTrigger id="activity-tech" className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={ALL}>{t("profile.activity.all.techs")}</SelectItem>
                {techs.map((x) => (
                  <SelectItem key={x.id} value={String(x.id)}>
                    {x.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </div>
      {isPending ? (
        <Skeleton role="status" aria-label={t("loading")} className="h-36 w-full" />
      ) : error ? (
        <QueryError error={error} retry={refetch} />
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {t(search.by === "tasks" ? "profile.activity.total.tasks" : "profile.activity.total.sources", {
              count: data.total,
            })}
          </p>
          <Heatmap
            label={t("profile.activity.grid")}
            from={data.from}
            to={data.to}
            days={data.days}
            max={data.max}
            by={data.by}
            selected={search.day}
            onSelect={(day) => onChange({ day: day === search.day ? undefined : day })}
          />
        </>
      )}
      {search.day && <DayWork date={search.day} filters={filters} onClose={() => onChange({ day: undefined })} />}
    </section>
  );
}

/** What was done on one day: its tasks with that day's PRs and commits. */
function DayWork({
  date,
  filters,
  onClose,
}: {
  date: string;
  filters: Pick<ActivitySearch, "repo" | "tech">;
  onClose: () => void;
}) {
  const { data, error, isPending, refetch } = useQuery(dayWorkQuery(date, filters));
  return (
    <section aria-labelledby="profile-day" className="flex flex-col gap-3 rounded-xl p-4 ring-1 ring-foreground/10">
      <div className="flex items-start justify-between gap-2">
        <h3 id="profile-day" className="font-heading text-base font-semibold">
          {t("profile.day.title", { date: fmtDayLong(date) })}
        </h3>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label={t("profile.day.close")}>
          <XIcon />
        </Button>
      </div>
      {isPending ? (
        <Skeleton role="status" aria-label={t("loading")} className="h-12 w-full" />
      ) : error ? (
        <QueryError error={error} retry={refetch} />
      ) : data.tasks.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("profile.day.none")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {data.tasks.map((task) => (
            <li key={task.id} className="flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <Ticket ticket={task.ticket} />
                <Link
                  to="/task/$id"
                  params={{ id: String(task.id) }}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {task.title}
                </Link>
              </div>
              <ul className="flex flex-col gap-0.5 text-sm">
                {task.sources.map((s) => (
                  <li key={s.id} className="flex flex-wrap gap-x-2">
                    <a href={s.url} rel="noreferrer" className="font-mono break-all underline underline-offset-4">
                      {s.label}
                    </a>
                    {s.title && <span className="text-muted-foreground">{s.title}</span>}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
