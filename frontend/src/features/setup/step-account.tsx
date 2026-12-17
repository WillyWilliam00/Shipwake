import { Badge } from "@/components/ui/badge";
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { t } from "@/lib/i18n";
import { useSaveConfig } from "./queries";
import type { SetupData } from "./setup-wizard";
import { StepPanel } from "./step-panel";

/** Whose GitHub work to read, and what other people on the tailnet may do. */
export function StepAccount({ data }: { data: SetupData }) {
  const save = useSaveConfig();
  return (
    <StepPanel title={t("setup.step.account")} lead={t("setup.account.lead")}>
      <FieldSet>
        <FieldLegend className="sr-only">{t("setup.step.account")}</FieldLegend>
        {data.accounts.length === 0 && <FieldDescription>{t("setup.account.none")}</FieldDescription>}
        <RadioGroup value={data.config.github_user} onValueChange={(v) => save.mutate({ github_user: v })}>
          {data.accounts.map((a) => (
            <Field key={a.login} orientation="horizontal">
              <RadioGroupItem value={a.login} id={`account-${a.login}`} />
              <FieldLabel htmlFor={`account-${a.login}`} className="font-mono break-all">
                {a.login}
                {a.active && <Badge variant="outline">{t("setup.account.active")}</Badge>}
              </FieldLabel>
            </Field>
          ))}
        </RadioGroup>
      </FieldSet>
      <FieldSet>
        <FieldLegend>{t("setup.account.others")}</FieldLegend>
        {data.network === "local" && <FieldDescription>{t("setup.account.others.local")}</FieldDescription>}
        <RadioGroup value={data.config.others} onValueChange={(v) => save.mutate({ others: v as "read" | "none" })}>
          {(["read", "none"] as const).map((v) => (
            <Field key={v} orientation="horizontal">
              <RadioGroupItem value={v} id={`others-${v}`} />
              <FieldLabel htmlFor={`others-${v}`}>{t(`setup.account.others.${v}`)}</FieldLabel>
            </Field>
          ))}
        </RadioGroup>
      </FieldSet>
    </StepPanel>
  );
}
