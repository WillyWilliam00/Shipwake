import { configPatchSchema } from "@shipwake/shared";
import { CircleCheckIcon, CircleXIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { t, type TKey } from "@/lib/i18n";
import { ChipEditor } from "./chip-editor";
import { useInstallSkills, useSaveConfig } from "./queries";
import type { SetupData } from "./setup-wizard";
import { StepPanel, StepSection } from "./step-panel";

function Mark({ ok }: { ok: boolean }) {
  const Icon = ok ? CircleCheckIcon : CircleXIcon;
  return (
    <Icon
      aria-label={t(ok ? "setup.ok" : "setup.missing")}
      className={ok ? "size-4 shrink-0 text-primary" : "size-4 shrink-0 text-destructive"}
    />
  );
}

/** The product skills: which agents were found, where the skills are installed, and installing them. */
export function StepSkills({ data }: { data: SetupData }) {
  const install = useInstallSkills();
  const save = useSaveConfig();
  const { skills, link } = data;
  return (
    <StepPanel title={t("setup.step.skills")} lead={t("setup.skills.lead")}>
      <StepSection title={t("setup.skills.agents")}>
        {skills.agents.length ? (
          <ul className="flex flex-col gap-1 text-sm">
            {skills.agents.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-x-3">
                <span>{a.name}</span>
                <span className="text-muted-foreground">{a.how}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("setup.skills.noAgents")}</p>
        )}
      </StepSection>
      <StepSection title={t("setup.skills.folders")}>
        <ul className="flex flex-col gap-2 text-sm">
          {skills.targets.map((target) => {
            const missing = Object.entries(target.skills).filter(([, state]) => state !== "current");
            return (
              <li key={target.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="flex min-w-0 items-center gap-2">
                  <Mark ok={!missing.length} />
                  <code className="font-mono break-all">{target.dir}</code>
                </span>
                <span className="text-muted-foreground">
                  {missing.length
                    ? missing.map(([name, state]) => `${name}: ${t(`setup.skills.state.${state}` as TKey)}`).join(", ")
                    : t("setup.skills.installed")}
                </span>
              </li>
            );
          })}
          <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex min-w-0 items-center gap-2">
              <Mark ok={link.linked && link.on_path} />
              <code className="font-mono break-all">shipwake → {link.path}</code>
            </span>
            <span className="text-muted-foreground">{t("setup.skills.link")}</span>
          </li>
        </ul>
      </StepSection>
      {skills.conflicts.length > 0 && (
        <Alert variant="destructive">
          <AlertDescription>
            {t("setup.skills.conflicts", { paths: skills.conflicts.map((c) => c.path).join(", ") })}
          </AlertDescription>
        </Alert>
      )}
      <div>
        <Button onClick={() => install.mutate()} disabled={install.isPending}>
          {t("setup.skills.install")}
        </Button>
      </div>
      <StepSection title={t("setup.skills.custom")}>
        <ChipEditor
          id="skills-dirs"
          label={t("setup.skills.custom")}
          hint={t("setup.skills.custom.hint")}
          placeholder="~/my-agent/skills"
          items={data.config.skills_dirs}
          schema={configPatchSchema.shape.skills_dirs.unwrap()}
          onChange={(items) => save.mutate({ skills_dirs: items })}
        />
      </StepSection>
    </StepPanel>
  );
}
