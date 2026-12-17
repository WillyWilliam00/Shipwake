import { useMe } from "@/features/session/use-me";
import { t } from "@/lib/i18n";

/** The totals under the home page's title. */
export function Stats() {
  const { stats } = useMe();
  const items = [
    [stats.tasks, "stats.tasks"],
    [stats.learnings, "stats.learnings"],
    [stats.technologies, "stats.technologies"],
    [stats.repos, "stats.repos"],
    ...(stats.pending ? [[stats.pending, "stats.pending"] as const] : []),
  ] as const;
  return (
    <dl aria-label={t("stats.label")} className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
      {items.map(([n, key]) => (
        <div key={key} className="flex gap-1">
          <dt className="sr-only">{t(key)}</dt>
          <dd>
            <span className="font-semibold text-foreground">{n}</span> <span aria-hidden>{t(key)}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
