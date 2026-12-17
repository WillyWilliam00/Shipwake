import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { t } from "@/lib/i18n";
import { PRESETS, type Preset, type ProfileSearch, type Range } from "./period";

type PeriodChange = Pick<ProfileSearch, "period" | "from" | "to">;

/** Presets (30 days to all time) or a custom range; the choice goes to the URL through `onChange`. */
export function PeriodPicker({
  search,
  range,
  onChange,
}: {
  search: PeriodChange;
  range: Range;
  onChange: (next: PeriodChange) => void;
}) {
  const custom = Boolean(search.from || search.to);
  const [editing, setEditing] = useState(custom);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => {
      const v = data.get(name);
      return typeof v === "string" && v ? v : undefined;
    };
    onChange({ period: search.period, from: value("from"), to: value("to") });
  };
  return (
    <div className="flex flex-col gap-3">
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        aria-label={t("profile.period.label")}
        className="flex-wrap"
        value={editing || custom ? "custom" : search.period}
        onValueChange={(v) => {
          if (!v) return;
          if (v === "custom") return setEditing(true);
          setEditing(false);
          onChange({ period: v as Preset, from: undefined, to: undefined });
        }}
      >
        {PRESETS.map((p) => (
          <ToggleGroupItem key={p} value={p}>
            {t(`profile.period.${p}`)}
          </ToggleGroupItem>
        ))}
        <ToggleGroupItem value="custom">{t("profile.period.custom")}</ToggleGroupItem>
      </ToggleGroup>
      {(editing || custom) && (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3" aria-label={t("profile.period.custom")}>
          <Field className="w-auto">
            <FieldLabel htmlFor="profile-from">{t("profile.period.from")}</FieldLabel>
            <Input id="profile-from" name="from" type="date" defaultValue={range.from ?? ""} max={range.to} />
          </Field>
          <Field className="w-auto">
            <FieldLabel htmlFor="profile-to">{t("profile.period.to")}</FieldLabel>
            <Input id="profile-to" name="to" type="date" defaultValue={range.to} />
          </Field>
          <Button type="submit" variant="secondary">
            {t("profile.period.apply")}
          </Button>
        </form>
      )}
    </div>
  );
}
