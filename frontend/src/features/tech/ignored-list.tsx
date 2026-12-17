import { useQuery } from "@tanstack/react-query";
import { CardsSkeleton } from "@/components/cards-skeleton";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { ignoredQuery, useUnignoreTech } from "./queries";

/** Settings: the names marked "Not a technology", each with Undo. */
export function IgnoredList() {
  const { data, error, isPending, refetch } = useQuery(ignoredQuery);
  const unignore = useUnignoreTech();
  return (
    <section aria-labelledby="ignored-title" className="flex flex-col gap-3 border-t pt-6">
      <h2 id="ignored-title" className="font-heading text-xl font-semibold">
        {t("tech.ignored.title")}
      </h2>
      <p className="text-sm text-muted-foreground">{t("tech.ignored.lead")}</p>
      {isPending && <CardsSkeleton count={1} />}
      {error && <QueryError error={error} retry={refetch} />}
      {data && !data.ignored.length && <p className="text-sm text-muted-foreground">{t("tech.ignored.empty")}</p>}
      {data && data.ignored.length > 0 && (
        <ul className="flex flex-col divide-y rounded-lg border">
          {data.ignored.map((x) => (
            <li key={x.name} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0 text-sm break-words">
                <span className="font-medium">{x.name}</span>
                {x.aliases.length > 0 && (
                  <span className="text-muted-foreground"> {t("tech.aka", { aliases: x.aliases.join(", ") })}</span>
                )}
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => unignore.mutate(x.name)}
                aria-label={t("tech.unignore.label", { name: x.name })}
              >
                {t("tech.unignore")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
