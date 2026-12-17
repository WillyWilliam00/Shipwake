import type { TaskDetail as Task } from "@shipwake/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Markdown } from "@/components/markdown";
import { Meta, Ticket } from "@/components/meta";
import { NotFound } from "@/components/not-found";
import { PageHeading } from "@/components/page-heading";
import { QueryError } from "@/components/query-error";
import { AlsoIn, SourceLink } from "@/components/source-link";
import { TechChips } from "@/components/tech-chips";
import { Time } from "@/components/time";
import { Skeleton } from "@/components/ui/skeleton";
import { LearningCard } from "@/features/learnings/learning-card";
import { useIsOwner } from "@/features/session/use-me";
import { ApiError } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { taskQuery } from "./queries";
import { TaskEditDialog } from "./task-edit-dialog";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-heading text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** The task's PRs and commits on GitHub, each with the other tasks recorded from it (a PR closing several tickets). */
function Sources({ task }: { task: Task }) {
  return (
    <ul className="flex flex-col gap-2">
      {task.sources.map((s) => (
        <li key={s.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
          <SourceLink source={s} />
          {s.title && s.title !== task.title && <span>{s.title}</span>}
          {s.branch && <span className="text-muted-foreground">→ {s.branch}</span>}
          <span className="text-muted-foreground">
            <Time iso={s.merged_at} />
          </span>
          {s.additions != null && (
            <span className="font-mono text-xs text-muted-foreground">
              +{s.additions} −{s.deletions ?? 0}
            </span>
          )}
          <AlsoIn tasks={s.tasks} />
        </li>
      ))}
    </ul>
  );
}

function TaskSkeleton() {
  return (
    <div role="status" aria-label={t("loading")} className="flex flex-col gap-4">
      <Skeleton className="h-8 w-3/4" />
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

/** A task's page: what was done and why, its learnings, PRs and commits, related tasks and keywords. */
export function TaskDetail({ id }: { id: number }) {
  const owner = useIsOwner();
  const { data: task, error, isPending, refetch } = useQuery(taskQuery(id));
  if (isPending) return <TaskSkeleton />;
  if (error)
    return error instanceof ApiError && error.status === 404 ? (
      <NotFound />
    ) : (
      <QueryError error={error} retry={refetch} />
    );
  const sameDay = !task.first_at || task.first_at.slice(0, 10) === task.last_at?.slice(0, 10);
  const when = sameDay
    ? fmtDate(task.last_at)
    : t("task.when", { first: fmtDate(task.first_at), last: fmtDate(task.last_at) });
  return (
    <article className="flex flex-col gap-6">
      <PageHeading title={task.title} actions={owner && <TaskEditDialog task={task} />}>
        <Meta>
          <Ticket ticket={task.ticket} />
          <span className="break-all">{task.repo}</span>
          <span>{when}</span>
        </Meta>
      </PageHeading>
      <TechChips techs={task.technologies} />
      {task.summary && (
        <Section title={t("task.summary")}>
          <Markdown>{task.summary}</Markdown>
        </Section>
      )}
      {task.problem && (
        <Section title={t("task.problem")}>
          <Markdown>{task.problem}</Markdown>
        </Section>
      )}
      {task.solution && (
        <Section title={t("task.solution")}>
          <Markdown>{task.solution}</Markdown>
        </Section>
      )}
      {task.learnings.length > 0 && (
        <Section title={t("task.learnings.title")}>
          <div className="flex flex-col gap-3">
            {task.learnings.map((l) => (
              <LearningCard key={l.id} learning={l} showTask={false} />
            ))}
          </div>
        </Section>
      )}
      <Section title={t("task.sources")}>
        <Sources task={task} />
      </Section>
      {task.related.length > 0 && (
        <Section title={t("task.related")}>
          <ul className="flex flex-col gap-1 text-sm">
            {task.related.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline gap-2">
                <Ticket ticket={r.ticket} />
                <Link to="/task/$id" params={{ id: String(r.id) }} className="underline underline-offset-4">
                  {r.title}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {task.keywords.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t("task.keywords")}: {task.keywords.join(", ")}
        </p>
      )}
    </article>
  );
}
