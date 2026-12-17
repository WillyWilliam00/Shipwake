import { useForm } from "@tanstack/react-form";
import { PencilIcon } from "lucide-react";
import { useState } from "react";
import type { z } from "zod";
import { FormDialog } from "@/components/form-dialog";
import { TextField } from "@/components/form-field";
import { Button } from "@/components/ui/button";

export interface EditField {
  name: string;
  label: string;
  /** A textarea of this many rows; an input without. */
  rows?: number;
  description?: string;
}

interface Save<T> {
  mutateAsync: (value: T) => Promise<unknown>;
  reset: () => void;
  error: Error | null;
  isPending: boolean;
}

/**
 * Owner: an Edit button and its form dialog for a record (a task, a learning). The form (TanStack Form) validates with
 * `schema`, built from the field rules of @shipwake/shared, and sends what it outputs; the dialog stays open with the
 * server's message until the change is saved.
 */
export function EditDialog<T>({
  label,
  buttonLabel,
  title,
  values,
  schema,
  fields,
  save,
  variant = "ghost",
}: {
  label: string;
  buttonLabel?: string;
  title: string;
  values: Record<string, string>;
  schema: z.ZodType<T, Record<string, string>>;
  fields: EditField[];
  save: Save<T>;
  variant?: "ghost" | "outline";
}) {
  const [open, setOpen] = useState(false);
  const form = useForm({
    defaultValues: values,
    validators: { onSubmit: schema },
    onSubmit: async ({ value }) => {
      await save.mutateAsync(schema.parse(value));
      setOpen(false);
    },
  });
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          form.reset();
          save.reset();
        }
        setOpen(next);
      }}
      trigger={
        <Button variant={variant} size="sm" aria-label={buttonLabel ? label : undefined}>
          <PencilIcon data-icon="inline-start" />
          {buttonLabel ?? label}
        </Button>
      }
      title={title}
      error={save.error?.message}
      submitting={save.isPending}
      onSubmit={() => void form.handleSubmit().catch(() => {})}
    >
      {fields.map((f) => (
        <form.Field key={f.name} name={f.name}>
          {(field) => (
            <TextField
              field={field}
              label={f.label}
              {...(f.rows ? { rows: f.rows } : {})}
              {...(f.description ? { description: f.description } : {})}
            />
          )}
        </form.Field>
      ))}
    </FormDialog>
  );
}
