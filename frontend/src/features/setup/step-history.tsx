import { useState } from "react";
import { Copyable } from "@/components/copyable";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CollectProgress } from "@/features/activity/activity-status";
import { useActivity } from "@/features/activity/use-activity";
import { t } from "@/lib/i18n";
import { useStartCollect } from "./queries";
import type { SetupData } from "./setup-wizard";
import { StepPanel, StepSection } from "./step-panel";

const PERIODS = [3, 6, 12] as const;

/** Queue past work, follow the collection and the queue, and the addresses to open Shipwake from other devices. */
export function StepHistory({ data }: { data: SetupData }) {
  const [months, setMonths] = useState<number>(6);
  const collect = useStartCollect();
  const { data: activity } = useActivity();
  const queue = activity?.queue ?? data.queue;
  const run = activity?.collect;
  return (
    <StepPanel title={t("setup.step.history")} lead={t("setup.history.lead")}>
      <Field>
        <FieldLabel id="period-label">{t("setup.history.period")}</FieldLabel>
        <ToggleGroup
          type="single"
          variant="outline"
          value={String(months)}
          onValueChange={(v) => v && setMonths(Number(v))}
          aria-labelledby="period-label"
        >
          {PERIODS.map((n) => (
            <ToggleGroupItem key={n} value={String(n)}>
              {t("setup.history.months", { n })}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <div>
        <Button onClick={() => collect.mutate(months)} disabled={collect.isPending || run?.status === "running"}>
          {t("setup.history.queue")}
        </Button>
      </div>
      {run?.status === "running" && <CollectProgress run={run} />}
      {run && run.status !== "running" && (
        <p className="text-sm text-muted-foreground">
          {run.status === "failed"
            ? t("activity.collect.failed", { error: run.error ?? "" })
            : t("activity.collect.done", { prs: run.prs, commits: run.commits, repos: run.repos_done })}
        </p>
      )}
      <p className="text-sm">{t("setup.history.paste")}</p>
      <Copyable text={t("setup.history.prompt")} />
      <p className="text-sm text-muted-foreground">
        {t("setup.history.progress", { done: queue.done, pending: queue.pending, skipped: queue.skipped })}
      </p>
      <StepSection title={t("setup.urls.title")}>
        <p className="text-sm text-muted-foreground">
          {t(data.network === "local" ? "setup.urls.lead.local" : "setup.urls.lead")}
        </p>
        {data.urls.map((u) => (
          <Copyable key={u} text={u} />
        ))}
      </StepSection>
    </StepPanel>
  );
}
