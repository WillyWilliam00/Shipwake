import type { TechSummary } from "@shipwake/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CardsSkeleton } from "@/components/cards-skeleton";
import { EmptyState } from "@/components/empty-state";
import { Meta } from "@/components/meta";
import { PageHeading } from "@/components/page-heading";
import { QueryError } from "@/components/query-error";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useIsOwner } from "@/features/session/use-me";
import { t } from "@/lib/i18n";
import { techListQuery } from "./queries";
import { KeepButton, MergeDialog, NotTechButton } from "./tech-actions";
import { TechTable } from "./tech-table";
import type { TechTableView } from "./view";
import { WhereFrom } from "./where-from";

/** Owner: technologies the agent created from names it did not know, to keep, merge or drop. */
function Review({ fresh, all }: { fresh: TechSummary[]; all: TechSummary[] }) {
  return (
    <section id="review" aria-labelledby="review-title" className="flex scroll-mt-4 flex-col gap-3">
      <h2 id="review-title" className="font-heading text-lg font-semibold">
        {t("tech.review.title")}
      </h2>
      <p className="text-sm text-muted-foreground">{t("tech.review.lead")}</p>
      <ul className="grid gap-3 sm:grid-cols-2">
        {fresh.map((x) => (
          <li key={x.id}>
            <Card size="sm" className="h-full">
              <CardHeader>
                <CardTitle>
                  <h3>
                    <Link to="/tech/$id" params={{ id: String(x.id) }} className="underline-offset-4 hover:underline">
                      {x.name}
                    </Link>
                  </h3>
                </CardTitle>
                <Meta>
                  <span>{x.kind}</span>
                  <span>{t("task.learnings", { count: x.learnings })}</span>
                </Meta>
              </CardHeader>
              <CardContent className="flex-1" />
              <CardFooter className="flex flex-wrap gap-2">
                <KeepButton tech={x} />
                <MergeDialog tech={x} technologies={all} />
                <WhereFrom tech={x} />
                <NotTechButton tech={x} />
              </CardFooter>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The technologies page: the owner's review of new ones, then the table of all. */
export function TechList({
  view,
  onChange,
}: {
  view: TechTableView;
  onChange: (next: Partial<TechTableView>) => void;
}) {
  const owner = useIsOwner();
  const { data, error, isPending, refetch } = useQuery(techListQuery);
  const fresh = data?.technologies.filter((x) => x.is_new) ?? [];
  return (
    <>
      <PageHeading title={t("tech.title")}>
        <p className="text-sm text-muted-foreground">{t("tech.lead")}</p>
      </PageHeading>
      {isPending && <CardsSkeleton />}
      {error && <QueryError error={error} retry={refetch} />}
      {data && owner && fresh.length > 0 && <Review fresh={fresh} all={data.technologies} />}
      {data &&
        (data.technologies.length ? (
          <TechTable technologies={data.technologies} view={view} onChange={onChange} />
        ) : (
          <EmptyState title={t("tech.empty")}>{t("tech.empty.lead")}</EmptyState>
        ))}
    </>
  );
}
