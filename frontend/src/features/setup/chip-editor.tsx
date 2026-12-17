import { useForm } from "@tanstack/react-form";
import { XIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { t } from "@/lib/i18n";

/** Validates the whole list once the new item is in (a list schema of @shipwake/shared's configPatchSchema). */
interface ListSchema {
  safeParse(items: string[]): { success: boolean; error?: { issues: { message: string }[] } };
}

/**
 * An editable list of strings (branches, exclusions, folders): removable chips and a field to add one. `onChange`
 * receives the whole new list.
 */
export function ChipEditor({
  id,
  label,
  hint,
  items,
  placeholder,
  schema,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  items: string[];
  placeholder?: string;
  schema?: ListSchema;
  onChange: (items: string[]) => void;
}) {
  const form = useForm({
    defaultValues: { value: "" },
    onSubmit: ({ value, formApi }) => {
      const next = value.value.trim();
      if (next && !items.includes(next)) onChange([...items, next]);
      formApi.reset();
    },
  });
  return (
    <div className="flex flex-col gap-2">
      <ul aria-label={label} className="flex flex-wrap gap-1.5">
        {items.length === 0 && <li className="text-sm text-muted-foreground">{t("setup.list.empty")}</li>}
        {items.map((x) => (
          <li key={x}>
            <Badge variant="secondary" className="h-7 gap-1 pr-0.5 font-mono">
              {x}
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t("setup.remove", { name: x })}
                onClick={() => onChange(items.filter((y) => y !== x))}
              >
                <XIcon />
              </Button>
            </Badge>
          </li>
        ))}
      </ul>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.Field
          name="value"
          validators={{
            onSubmit: ({ value }) =>
              value.trim() && schema ? schema.safeParse([...items, value.trim()]).error?.issues[0]?.message : undefined,
          }}
        >
          {(field) => {
            const errors = field.state.meta.errors.map((message) => ({ message: String(message) }));
            return (
              <Field data-invalid={errors.length > 0 || undefined}>
                <FieldLabel htmlFor={id}>{label}</FieldLabel>
                <div className="flex gap-2">
                  <Input
                    id={id}
                    value={field.state.value}
                    onChange={(e) => field.handleChange(e.target.value)}
                    placeholder={placeholder}
                    autoComplete="off"
                    aria-invalid={errors.length > 0}
                    aria-describedby={hint ? `${id}-hint` : undefined}
                  />
                  <Button type="submit" variant="outline">
                    {t("setup.add")}
                  </Button>
                </div>
                {hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
                <FieldError errors={errors} />
              </Field>
            );
          }}
        </form.Field>
      </form>
    </div>
  );
}
