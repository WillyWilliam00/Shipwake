import { configPatchSchema } from "@shipwake/shared";
import { t } from "@/lib/i18n";
import { ChipEditor } from "./chip-editor";
import { useSaveConfig } from "./queries";
import type { SetupData } from "./setup-wizard";
import { StepPanel } from "./step-panel";

/** The central branches whose direct commits and merges are collected too. */
export function StepBranches({ data }: { data: SetupData }) {
  const save = useSaveConfig();
  return (
    <StepPanel title={t("setup.step.branches")} lead={t("setup.branches.lead")}>
      <ChipEditor
        id="branches"
        label={t("setup.branches.label")}
        placeholder="release"
        items={data.config.branches}
        schema={configPatchSchema.shape.branches.unwrap()}
        onChange={(items) => save.mutate({ branches: items })}
      />
    </StepPanel>
  );
}
