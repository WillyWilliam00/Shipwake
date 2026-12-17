import type { SearchResult } from "@shipwake/shared";
import { Link } from "@tanstack/react-router";
import { Highlighted } from "@/components/highlighted";
import { Meta, Ticket } from "@/components/meta";
import { AlsoIn, SourceLink } from "@/components/source-link";
import { Time } from "@/components/time";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { t } from "@/lib/i18n";

/** A task or learning found by search: the snippet with the matches marked, its PRs and commits and their other tasks. */
export function ResultCard({ result }: { result: SearchResult }) {
  const taskId = result.type === "task" ? result.id : result.task_id;
  return (
    <Card size="sm">
      <CardHeader>
        <Badge variant={result.type === "learning" ? "secondary" : "outline"}>
          {t(result.type === "learning" ? "search.learning" : "search.task")}
        </Badge>
        <CardTitle>
          <h2 className="text-base leading-snug">
            {taskId ? (
              <Link to="/task/$id" params={{ id: String(taskId) }} className="underline-offset-4 hover:underline">
                {result.title}
              </Link>
            ) : (
              result.title
            )}
          </h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        <p className="text-sm break-words">
          <Highlighted snippet={result.snippet} />
        </p>
        <Meta>
          <Ticket ticket={result.ticket} />
          {result.repo && <span className="break-all">{result.repo}</span>}
          <Time iso={result.date} />
          {result.technologies.length > 0 && <span>{result.technologies.join(", ")}</span>}
        </Meta>
        {result.sources.length > 0 && (
          <ul aria-label={t("search.sources")} className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {result.sources.map((s) => (
              <li key={`${s.kind}-${s.ref}`} className="flex flex-wrap gap-1">
                <SourceLink source={s} />
                <AlsoIn tasks={s.tasks} />
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
