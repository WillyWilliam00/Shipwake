import type { Kind, TechUsage as Usage } from "@shipwake/shared";
import { Link } from "@tanstack/react-router";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { CountBars } from "./bar-chart";
import { TrendBadge } from "./trend-badge";

const TOP = 8;

/** The period's technologies: the most used as a chart, then every one grouped by kind with its trend. */
export function TechUsage({ technologies }: { technologies: Usage[] }) {
  const used = technologies.filter((x) => x.tasks > 0);
  const groups = new Map<Kind, Usage[]>();
  for (const x of technologies) groups.set(x.kind, [...(groups.get(x.kind) ?? []), x]);
  const kinds = [...groups.keys()].sort(
    (a, b) => total(groups.get(b) ?? []) - total(groups.get(a) ?? []) || a.localeCompare(b),
  );
  return (
    <section aria-labelledby="profile-tech" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="profile-tech" className="font-heading text-lg font-semibold">
          {t("profile.tech")}
        </h2>
        <p className="text-sm text-muted-foreground">{t("profile.tech.lead")}</p>
      </div>
      {technologies.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("profile.tech.none")}</p>
      ) : (
        <>
          {used.length > 1 && (
            <figure className="flex flex-col gap-2">
              <figcaption className="text-sm font-medium">{t("profile.tech.top")}</figcaption>
              <CountBars
                horizontal
                label={t("profile.tech.col.tasks")}
                data={used.slice(0, TOP).map((x) => ({ name: x.name, value: x.tasks }))}
                className={HEIGHTS[Math.min(used.length, TOP)]}
              />
            </figure>
          )}
          {kinds.map((kind) => (
            <KindTable key={kind} kind={kind} technologies={groups.get(kind) ?? []} />
          ))}
        </>
      )}
    </section>
  );
}

const total = (list: Usage[]) => list.reduce((n, x) => n + x.tasks, 0);

/** Chart heights by number of bars (Tailwind needs the classes spelled out). */
const HEIGHTS: Record<number, string> = {
  2: "h-20",
  3: "h-28",
  4: "h-36",
  5: "h-44",
  6: "h-52",
  7: "h-60",
  8: "h-68",
};

function KindTable({ kind, technologies }: { kind: Kind; technologies: Usage[] }) {
  const id = `profile-kind-${kind}`;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="font-heading text-base font-semibold">
        {t(`profile.kind.${kind}`)}
      </h3>
      <Table aria-labelledby={id} className="min-w-xl table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="w-[30%]">{t("profile.tech.col.name")}</TableHead>
            <TableHead className="w-[13%] text-right">{t("profile.tech.col.tasks")}</TableHead>
            <TableHead className="w-[14%] text-right">{t("profile.tech.col.learnings")}</TableHead>
            <TableHead className="w-[15%] pl-4">{t("profile.tech.col.trend")}</TableHead>
            <TableHead>{t("profile.tech.col.used")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {technologies.map((x) => (
            <TableRow key={x.id}>
              <TableCell className="truncate font-medium">
                <Link to="/tech/$id" params={{ id: String(x.id) }} className="underline-offset-4 hover:underline">
                  {x.name}
                </Link>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {x.tasks}
                {x.previous_tasks !== null && (
                  <span className="block text-xs text-muted-foreground">
                    {t("profile.tech.previous", { count: x.previous_tasks })}
                  </span>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">{x.learnings}</TableCell>
              <TableCell className="pl-4">{x.trend && <TrendBadge trend={x.trend} />}</TableCell>
              <TableCell className="text-sm whitespace-nowrap text-muted-foreground">
                {x.first_used &&
                  t("profile.tech.used", { first: fmtDate(x.first_used), last: fmtDate(x.last_used ?? x.first_used) })}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}
