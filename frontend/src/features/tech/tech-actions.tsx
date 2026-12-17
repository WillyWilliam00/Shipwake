import type { TechSummary } from "@shipwake/shared";
import { useForm } from "@tanstack/react-form";
import { useState } from "react";
import { z } from "zod";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { FormDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { t } from "@/lib/i18n";
import { useIgnoreTech, useKeepTech, useMergeTech } from "./queries";

type Named = Pick<TechSummary, "id" | "name">;

/** Owner: keep a new technology as it is. */
export function KeepButton({ tech }: { tech: Named }) {
  const keep = useKeepTech();
  return (
    <Button size="sm" onClick={() => keep.mutate(tech)} aria-label={t("tech.keep.label", { name: tech.name })}>
      {t("tech.keep")}
    </Button>
  );
}

const mergeSchema = z.object({ into: z.string().min(1, t("merge.choose")) });

/** Owner: "Merge into…" another technology, chosen in a dialog. */
export function MergeDialog({ tech, technologies }: { tech: Named; technologies: Named[] }) {
  const [open, setOpen] = useState(false);
  const merge = useMergeTech();
  const form = useForm({
    defaultValues: { into: "" },
    validators: { onSubmit: mergeSchema },
    onSubmit: ({ value }) => {
      // optimistic: the dialog closes at once, a toast tells if the server refused
      merge.mutate({ tech, into: Number(value.into) });
      setOpen(false);
    },
  });
  const targets = technologies.filter((x) => x.id !== tech.id);
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (next) form.reset();
        setOpen(next);
      }}
      trigger={
        <Button size="sm" variant="outline" aria-label={t("tech.merge.label", { name: tech.name })}>
          {t("tech.merge")}
        </Button>
      }
      title={t("merge.title", { name: tech.name })}
      submitting={false}
      onSubmit={() => void form.handleSubmit()}
    >
      <form.Field name="into">
        {(field) => {
          const errors = field.state.meta.errors as { message?: string }[];
          return (
            <Field data-invalid={errors.length > 0 || undefined}>
              <FieldLabel htmlFor="merge-into">{t("merge.into")}</FieldLabel>
              <Select value={field.state.value} onValueChange={field.handleChange}>
                <SelectTrigger
                  id="merge-into"
                  className="w-full"
                  aria-invalid={errors.length > 0}
                  aria-describedby="merge-hint"
                >
                  <SelectValue placeholder={t("merge.choose")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {targets.map((x) => (
                      <SelectItem key={x.id} value={String(x.id)}>
                        {x.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <FieldDescription id="merge-hint">{t("merge.hint", { name: tech.name })}</FieldDescription>
              <FieldError errors={errors} />
            </Field>
          );
        }}
      </form.Field>
    </FormDialog>
  );
}

/** Owner: "Not a technology", after a confirmation saying how many tasks and learnings lose it. */
export function NotTechButton({
  tech,
  onDone,
}: {
  tech: Named & { tasks: number; learnings: number };
  onDone?: () => void;
}) {
  const ignore = useIgnoreTech();
  return (
    <ConfirmDialog
      trigger={
        <Button size="sm" variant="destructive" aria-label={t("tech.ignore.label", { name: tech.name })}>
          {t("tech.ignore")}
        </Button>
      }
      title={t("tech.ignore.title", { name: tech.name })}
      confirm={t("tech.ignore")}
      onConfirm={() => {
        ignore.mutate(tech);
        onDone?.();
      }}
    >
      <p>{t("tech.ignore.lead", { name: tech.name, tasks: tech.tasks, learnings: tech.learnings })}</p>
      <p>{t("tech.ignore.hint")}</p>
    </ConfirmDialog>
  );
}
