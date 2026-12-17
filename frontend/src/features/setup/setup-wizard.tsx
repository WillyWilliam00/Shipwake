import type { setupSchema } from "@shipwake/shared";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { CheckIcon } from "lucide-react";
import type { z } from "zod";
import { CardsSkeleton } from "@/components/cards-skeleton";
import { PageHeading } from "@/components/page-heading";
import { QueryError } from "@/components/query-error";
import { Button } from "@/components/ui/button";
import { useMe } from "@/features/session/use-me";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { setupQuery, useSaveConfig } from "./queries";
import { STEPS } from "./search";
import { StepAccount } from "./step-account";
import { StepBranches } from "./step-branches";
import { StepHistory } from "./step-history";
import { StepRepos } from "./step-repos";
import { StepRequirements } from "./step-requirements";
import { StepSkills } from "./step-skills";

export type SetupData = z.infer<typeof setupSchema>;

/** `/setup` (first run) and `/settings`: the same steps, the wizard ends with Finish. */
export type SetupMode = "/setup" | "/settings";

function Steps({ mode, step }: { mode: SetupMode; step: number }) {
  return (
    <nav aria-label={t("setup.steps")}>
      <ol className="flex flex-wrap gap-1 md:flex-col">
        {STEPS.map((id, i) => {
          const n = i + 1;
          const current = n === step;
          return (
            <li key={id}>
              <Link
                to={mode}
                search={{ step: n }}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:text-foreground",
                  current && "bg-muted font-medium text-foreground",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "flex size-5 items-center justify-center rounded-full border text-xs",
                    n < step && "border-primary bg-primary text-primary-foreground",
                  )}
                >
                  {n < step ? <CheckIcon className="size-3" /> : n}
                </span>
                {t(`setup.step.${id}`)}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Step({
  data,
  step,
  recheck,
  checking,
}: {
  data: SetupData;
  step: number;
  recheck: () => void;
  checking: boolean;
}) {
  switch (STEPS[step - 1]) {
    case "account":
      return <StepAccount data={data} />;
    case "repos":
      return <StepRepos data={data} />;
    case "branches":
      return <StepBranches data={data} />;
    case "skills":
      return <StepSkills data={data} />;
    case "history":
      return <StepHistory data={data} />;
    default:
      return <StepRequirements data={data} recheck={recheck} checking={checking} />;
  }
}

/** The setup wizard and Settings (owner): requirements, GitHub account, repositories, branches, skills, history. */
export function SetupWizard({ mode, step }: { mode: SetupMode; step: number }) {
  const me = useMe();
  const navigate = useNavigate();
  const save = useSaveConfig();
  const { data, error, isPending, isFetching, refetch } = useQuery(setupQuery);
  const last = step === STEPS.length;
  return (
    <>
      <PageHeading title={t(mode === "/setup" ? "setup.title" : "settings.title")}>
        {me.demo && <p className="text-sm text-muted-foreground">{t("setup.demo")}</p>}
      </PageHeading>
      <div className="grid gap-6 md:grid-cols-[12rem_minmax(0,1fr)]">
        <Steps mode={mode} step={step} />
        <div className="flex min-w-0 flex-col gap-6">
          {isPending && <CardsSkeleton count={2} />}
          {error && <QueryError error={error} retry={refetch} />}
          {data && <Step data={data} step={step} recheck={() => void refetch()} checking={isFetching} />}
          <div className="flex justify-between gap-2 border-t pt-4">
            {step > 1 ? (
              <Button asChild variant="outline">
                <Link to={mode} search={{ step: step - 1 }}>
                  {t("setup.back")}
                </Link>
              </Button>
            ) : (
              <span />
            )}
            {last ? (
              mode === "/setup" && (
                <Button
                  onClick={() => save.mutate({ setup_done: true }, { onSuccess: () => void navigate({ to: "/" }) })}
                  disabled={save.isPending}
                >
                  {t("setup.finish")}
                </Button>
              )
            ) : (
              <Button asChild>
                <Link to={mode} search={{ step: step + 1 }}>
                  {t("setup.next")}
                </Link>
              </Button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
