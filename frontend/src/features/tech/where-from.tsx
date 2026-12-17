import type { TechOrigins } from "@shipwake/shared";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { CardsSkeleton } from "@/components/cards-skeleton";
import { Meta, Ticket } from "@/components/meta";
import { QueryError } from "@/components/query-error";
import { Time } from "@/components/time";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { t } from "@/lib/i18n";
import { techOriginsQuery } from "./queries";

type Source = TechOrigins["tasks"][number]["sources"][number];

/** `hide`: a source titled like its record says nothing new. */
function Sources({ list, hide }: { list: Source[]; hide: string | null }) {
  if (!list.length) return <p className="text-sm text-muted-foreground">{t("origins.nosources")}</p>;
  return (
    <ul aria-label={t("origins.sources")} className="flex flex-col gap-1 text-sm">
      {list.map((s) => (
        <li key={s.id} className="flex flex-wrap gap-x-2">
          <a href={s.url} rel="noreferrer" className="font-mono break-all underline underline-offset-4">
            {s.label}
          </a>
          {s.title && s.title !== hide && <span className="text-muted-foreground">{s.title}</span>}
        </li>
      ))}
    </ul>
  );
}

function Origins({ data }: { data: TechOrigins }) {
  if (!data.tasks.length && !data.learnings.length) {
    return <p className="text-sm text-muted-foreground">{t("origins.unused")}</p>;
  }
  return (
    <>
      {data.tasks.length > 0 && (
        <section aria-labelledby="origins-tasks" className="flex flex-col gap-3">
          <h3 id="origins-tasks" className="font-medium">
            {t("origins.tasks", { n: data.tasks.length })}
          </h3>
          <ul className="flex flex-col gap-4">
            {data.tasks.map((x) => (
              <li key={x.id} className="flex flex-col gap-1">
                <Link to="/task/$id" params={{ id: String(x.id) }} className="font-medium underline underline-offset-4">
                  {x.title}
                </Link>
                <Meta>
                  <Ticket ticket={x.ticket} />
                  <span className="break-all">{x.repo}</span>
                  <Time iso={x.date} />
                </Meta>
                <Sources list={x.sources} hide={x.title} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.learnings.length > 0 && (
        <section aria-labelledby="origins-learnings" className="flex flex-col gap-3">
          <h3 id="origins-learnings" className="font-medium">
            {t("origins.learnings", { n: data.learnings.length })}
          </h3>
          <ul className="flex flex-col gap-4">
            {/* learnings have no page of their own: they are shown on their task's page */}
            {data.learnings.map((l) => (
              <li key={l.id} className="flex flex-col gap-1">
                {l.task_id ? (
                  <Link
                    to="/task/$id"
                    params={{ id: String(l.task_id) }}
                    className="font-medium underline underline-offset-4"
                  >
                    {l.title}
                  </Link>
                ) : (
                  <span className="font-medium">{l.title}</span>
                )}
                {l.task_id && (
                  <Meta>
                    {t("origins.learning.task")} <Ticket ticket={l.ticket} />
                    <span>{l.task_title ?? `#${l.task_id}`}</span>
                  </Meta>
                )}
                <Sources list={l.sources} hide={l.task_title} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function OriginsBody({ id }: { id: number }) {
  const { data, error, isPending, refetch } = useQuery(techOriginsQuery(id));
  if (isPending) return <CardsSkeleton count={2} />;
  if (error) return <QueryError error={error} retry={refetch} />;
  return <Origins data={data} />;
}

/**
 * "Where from?": a button opening the tasks and learnings tagged with a technology, each with its PRs and commits.
 * Loaded on open; following a link inside closes it.
 */
export function WhereFrom({ tech }: { tech: { id: number; name: string } }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={t("origins.label", { name: tech.name })}>
          {t("origins.button")}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[85svh] overflow-y-auto sm:max-w-2xl"
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a[href]")) setOpen(false);
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("origins.title", { name: tech.name })}</DialogTitle>
          <DialogDescription>{t("origins.lead")}</DialogDescription>
        </DialogHeader>
        {open && <OriginsBody id={tech.id} />}
      </DialogContent>
    </Dialog>
  );
}
