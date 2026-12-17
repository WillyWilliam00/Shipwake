import type { TechRef } from "@shipwake/shared";
import { Link } from "@tanstack/react-router";
import { Meta, Ticket } from "@/components/meta";
import { TechChips } from "@/components/tech-chips";
import { Time } from "@/components/time";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { t } from "@/lib/i18n";

interface TaskSummary {
  id: number;
  title: string;
  ticket: string | null;
  summary: string;
  last_at: string | null;
  learnings?: number;
  technologies?: TechRef[];
}

/** A task in a list: its title links to its page; `level` keeps the page's heading outline. */
export function TaskCard({ task, level = 3 }: { task: TaskSummary; level?: 2 | 3 | 4 }) {
  const Heading = `h${level}` as const;
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <Heading className="text-base leading-snug">
            <Link to="/task/$id" params={{ id: String(task.id) }} className="underline-offset-4 hover:underline">
              {task.title}
            </Link>
          </Heading>
        </CardTitle>
        <Meta>
          <Ticket ticket={task.ticket} />
          <Time iso={task.last_at} />
          {task.learnings ? <span>{t("task.learnings", { count: task.learnings })}</span> : null}
        </Meta>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {task.summary && <p className="line-clamp-3 text-sm text-muted-foreground">{task.summary}</p>}
        {task.technologies && <TechChips techs={task.technologies} />}
      </CardContent>
    </Card>
  );
}
