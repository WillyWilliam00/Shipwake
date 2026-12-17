import { useQuery } from "@tanstack/react-query";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { t } from "@/lib/i18n";
import { setupQuery, useSaveConfig } from "./queries";

/** Settings: whether the footer says when a newer release exists. */
export function UpdateSetting() {
  const { data } = useQuery(setupQuery);
  const save = useSaveConfig();
  if (!data) return null;
  return (
    <section className="border-t pt-6">
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="update-check">{t("settings.updates")}</FieldLabel>
          <FieldDescription>{t("settings.updates.hint")}</FieldDescription>
        </FieldContent>
        <Switch
          id="update-check"
          checked={data.config.update_check}
          onCheckedChange={(on) => save.mutate({ update_check: on })}
        />
      </Field>
    </section>
  );
}
