import type { Activity, CollectRun } from "@shipwake/shared";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Progress } from "@/components/ui/progress";
import { fmtDuration } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useActivity } from "./use-activity";

type Recorded = NonNullable<Activity["queue"]["last_recorded"]>;

const FEED_SIZE = 5;

/** A bar with its value said as text too ("3 of 10"), for screen readers. */
function Bar({ done, total, label }: { done: number; total: number; label: string }) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  return (
    <Progress
      value={percent}
      aria-label={label}
      aria-valuenow={percent}
      aria-valuetext={`${done} / ${total}`}
      className="h-2"
    />
  );
}

/** The queue as the agent works through it: done of total, the time left, the last recorded tasks. */
function QueueProgress({ queue, feed }: { queue: Activity["queue"]; feed: Recorded[] }) {
  const done = queue.done + queue.skipped;
  const total = done + queue.pending;
  return (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap justify-between gap-x-4 text-sm">
        <span>{t("activity.queue", { done, total })}</span>
        {queue.eta_seconds != null && queue.pending > 0 && (
          <span className="text-muted-foreground">{t("activity.eta", { time: fmtDuration(queue.eta_seconds) })}</span>
        )}
      </p>
      <Bar done={done} total={total} label={t("activity.queue.label")} />
      {feed.length > 0 && (
        <div className="flex flex-col gap-1">
          <h2 className="text-xs font-medium text-muted-foreground">{t("activity.feed")}</h2>
          <ul aria-live="polite" className="flex flex-col gap-0.5 text-sm">
            {feed.map((x) => (
              <li key={`${x.task_id}-${x.recorded_at}`} className="truncate">
                <Link to="/task/$id" params={{ id: String(x.task_id) }} className="underline-offset-4 hover:underline">
                  {x.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The latest finished (or failed) collection; a first collect without --since says how far back it went. */
export function CollectOutcome({ run }: { run: CollectRun }) {
  const first = run.first_collect;
  return (
    <div className="flex flex-col gap-1 text-sm text-muted-foreground">
      <p>
        {run.status === "failed"
          ? t("activity.collect.failed", { error: run.error ?? "" })
          : t("activity.collect.done", { prs: run.prs, commits: run.commits, repos: run.repos_done })}
      </p>
      {first && (
        <p>
          {t("activity.collect.first", { days: first.days, since: first.since })} {t("activity.collect.first.older")}{" "}
          <code className="rounded bg-muted px-1 font-mono text-foreground">
            shipwake collect --since {first.older_since}
          </code>
        </p>
      )}
    </div>
  );
}

/** A running collection: the current repository, repositories done of total, PRs and commits found. */
export function CollectProgress({ run }: { run: CollectRun }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap justify-between gap-x-4 text-sm">
        <span>
          {t("activity.collect")}: {t("activity.collect.repos", { done: run.repos_done, total: run.repos_total })}
        </span>
        <span className="text-muted-foreground">
          {t("activity.collect.found", { prs: run.prs, commits: run.commits })}
        </span>
      </p>
      <Bar done={run.repos_done} total={run.repos_total} label={t("activity.collect.label")} />
      {run.current && (
        <p className="truncate text-xs text-muted-foreground">{t("activity.collect.current", { repo: run.current })}</p>
      )}
    </div>
  );
}

/**
 * Live progress under the header, on every page, while something happens: a collection running, or an agent
 * recording the queue (anything recorded in the last minute). Hidden when idle.
 */
export function ActivityStatus() {
  const { data } = useActivity();
  const [feed, setFeed] = useState<Recorded[]>([]);
  const last = data?.queue.last_recorded;
  // remember the tasks recorded while this page is open (the API reports only the latest one)
  if (data?.active && last && (feed[0]?.task_id !== last.task_id || feed[0].recorded_at !== last.recorded_at)) {
    setFeed([last, ...feed.filter((x) => x.task_id !== last.task_id)].slice(0, FEED_SIZE));
  }
  if (!data?.active) return null;
  const collecting = data.collect?.status === "running";
  const recording = data.queue.pending > 0 || feed.length > 0;
  if (!collecting && !recording) return null;
  return (
    <section
      aria-label={t("activity.label")}
      className="mx-auto flex w-full max-w-4xl flex-col gap-4 border-b px-4 py-3 sm:px-6"
    >
      {collecting && data.collect && <CollectProgress run={data.collect} />}
      {recording && <QueueProgress queue={data.queue} feed={feed} />}
    </section>
  );
}
