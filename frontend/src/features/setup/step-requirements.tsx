import type { Check } from "@shipwake/shared";
import { CircleAlertIcon, CircleCheckIcon, CircleXIcon } from "lucide-react";
import { Copyable } from "@/components/copyable";
import { Button } from "@/components/ui/button";
import { t, type TKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { SetupData } from "./setup-wizard";
import { StepPanel } from "./step-panel";

function Status({ check }: { check: Check }) {
  if (check.ok) return <CircleCheckIcon aria-label={t("setup.ok")} className="mt-0.5 size-5 shrink-0 text-primary" />;
  const Icon = check.required ? CircleXIcon : CircleAlertIcon;
  return (
    <Icon
      aria-label={t(check.required ? "setup.missing" : "setup.optional")}
      className={cn("mt-0.5 size-5 shrink-0", check.required ? "text-destructive" : "text-muted-foreground")}
    />
  );
}

/** What Shipwake needs on this machine (gh, an agent; Tailscale optional) and how to fix what is missing. */
export function StepRequirements({
  data,
  recheck,
  checking,
}: {
  data: SetupData;
  recheck: () => void;
  checking: boolean;
}) {
  return (
    <StepPanel title={t("setup.step.requirements")} lead={t("setup.req.lead")}>
      <ul className="flex flex-col gap-3">
        {data.requirements.map((c) => (
          <li key={c.id} className="flex gap-3">
            <Status check={c} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <strong className="font-medium">{t(`setup.req.${c.id}` as TKey)}</strong>
              <span className="text-sm break-words text-muted-foreground">{c.detail}</span>
              {c.fix && <Copyable text={c.fix} />}
            </div>
          </li>
        ))}
      </ul>
      {data.network === "local" && <p className="text-sm text-muted-foreground">{t("setup.req.local")}</p>}
      <div>
        <Button variant="outline" onClick={recheck} disabled={checking}>
          {t("setup.checkAgain")}
        </Button>
      </div>
    </StepPanel>
  );
}
