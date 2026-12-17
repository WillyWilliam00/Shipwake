import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { CardsSkeleton } from "@/components/cards-skeleton";
import { NotFound } from "@/components/not-found";
import { PageHeading } from "@/components/page-heading";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { LearningCard } from "@/features/learnings/learning-card";
import { TechProfile } from "@/features/profile/tech-profile";
import { useIsOwner } from "@/features/session/use-me";
import { TaskCard } from "@/features/tasks/task-card";
import { ApiError } from "@/lib/api";
import { t } from "@/lib/i18n";
import { techQuery } from "./queries";
import { KeepButton, NotTechButton } from "./tech-actions";
import { WhereFrom } from "./where-from";

/** A technology's page: its learnings and tasks, by year when there are several. */
export function TechDetail({ id, year }: { id: number; year?: number | undefined }) {
  const owner = useIsOwner();
  const navigate = useNavigate();
  const { data: x, error, isPending, refetch } = useQuery(techQuery(id, year));
  if (isPending) return <CardsSkeleton />;
  if (error)
    return error instanceof ApiError && error.status === 404 ? (
      <NotFound />
    ) : (
      <QueryError error={error} retry={refetch} />
    );
  const facts = [
    x.kind,
    x.parent && t("tech.parent", { parent: x.parent }),
    x.children.length > 0 && t("tech.children", { children: x.children.map((c) => c.name).join(", ") }),
    x.aliases.length > 0 && t("tech.aka", { aliases: x.aliases.join(", ") }),
  ].filter(Boolean);
  return (
    <>
      <PageHeading
        title={x.name}
        actions={
          <>
            <WhereFrom tech={x} />
            {owner && x.is_new && <KeepButton tech={x} />}
            {owner && (
              <NotTechButton
                tech={{ id: x.id, name: x.name, ...x.counts }}
                onDone={() => void navigate({ to: "/tech", search: {} })}
              />
            )}
          </>
        }
      >
        <p className="text-sm break-words text-muted-foreground">{facts.join(" · ")}</p>
      </PageHeading>
      {x.years.length > 1 && (
        <nav aria-label={t("tech.year.label")} className="flex flex-wrap gap-1">
          {[undefined, ...x.years].map((y) => (
            <Button
              key={y ?? "all"}
              asChild
              size="sm"
              variant={y === x.year || (!y && !x.year) ? "secondary" : "ghost"}
            >
              <Link
                to="/tech/$id"
                params={{ id: String(x.id) }}
                search={y ? { year: y } : {}}
                aria-current={y === (x.year ?? undefined) ? "page" : undefined}
              >
                {y ?? t("tech.year.all")}
              </Link>
            </Button>
          ))}
        </nav>
      )}
      <TechProfile id={x.id} year={x.year ?? undefined} />
      <section aria-labelledby="tech-learnings" className="flex flex-col gap-3">
        <h2 id="tech-learnings" className="font-heading text-lg font-semibold">
          {t("tech.detail.learnings")}
        </h2>
        {x.learnings.length ? (
          x.learnings.map((l) => <LearningCard key={l.id} learning={l} />)
        ) : (
          <p className="text-sm text-muted-foreground">{t("tech.detail.none.learnings")}</p>
        )}
      </section>
      <section aria-labelledby="tech-tasks" className="flex flex-col gap-3">
        <h2 id="tech-tasks" className="font-heading text-lg font-semibold">
          {t("tech.detail.tasks")}
        </h2>
        {x.tasks.length ? (
          x.tasks.map((task) => <TaskCard key={task.id} task={task} />)
        ) : (
          <p className="text-sm text-muted-foreground">{t("tech.detail.none.tasks")}</p>
        )}
      </section>
    </>
  );
}
