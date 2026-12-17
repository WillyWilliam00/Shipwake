import type { ProfileTotals } from "@shipwake/shared";
import { t, type TKey } from "@/lib/i18n";

const ITEMS = ["tasks", "prs", "commits", "repos", "learnings", "active_days"] as const;

/** The headline numbers of the period, each with its change against the previous period of the same length. */
export function Totals({ totals, previous }: { totals: ProfileTotals; previous: ProfileTotals | null }) {
  return (
    <dl aria-label={t("profile.totals")} className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {ITEMS.map((key) => {
        const delta = previous ? totals[key] - previous[key] : null;
        return (
          <div key={key} className="flex flex-col gap-1 rounded-xl p-3 ring-1 ring-foreground/10">
            <dt className="text-sm text-muted-foreground">{t(`profile.totals.${key}` as TKey)}</dt>
            <dd className="font-heading text-2xl font-semibold tabular-nums">{totals[key]}</dd>
            {delta !== null && (
              <dd className="text-xs text-muted-foreground">
                {delta === 0
                  ? t("profile.totals.same")
                  : t("profile.totals.delta", { delta: delta > 0 ? `+${delta}` : `−${-delta}` })}
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}
