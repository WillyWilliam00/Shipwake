import type { AnyFieldApi } from "@tanstack/react-form";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

/**
 * A TanStack Form text field with its label, hint and errors (from the Zod schemas of @shipwake/shared), wired for
 * screen readers: `aria-invalid` and the hint and error described by the control.
 */
export function TextField({
  field,
  label,
  description,
  rows,
}: {
  field: AnyFieldApi;
  label: string;
  description?: string;
  /** A textarea with this many rows; an input without. */
  rows?: number;
}) {
  const id = `field-${field.name as string}`;
  const shown = field.state.meta.isTouched || field.form.state.submissionAttempts > 0;
  const errors = (shown ? field.state.meta.errors : []) as { message?: string }[];
  const invalid = errors.length > 0;
  const props = {
    id,
    name: field.name as string,
    value: field.state.value as string,
    onBlur: field.handleBlur,
    "aria-invalid": invalid,
    "aria-describedby": [description && `${id}-hint`, invalid && `${id}-error`].filter(Boolean).join(" ") || undefined,
  };
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {rows ? (
        <Textarea {...props} rows={rows} onChange={(e) => field.handleChange(e.target.value)} />
      ) : (
        <Input {...props} onChange={(e) => field.handleChange(e.target.value)} />
      )}
      {description && <FieldDescription id={`${id}-hint`}>{description}</FieldDescription>}
      <FieldError id={`${id}-error`} errors={errors} />
    </Field>
  );
}
