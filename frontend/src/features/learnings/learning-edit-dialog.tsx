import { learningFields, type Learning } from "@shipwake/shared";
import { z } from "zod";
import { EditDialog } from "@/components/edit-dialog";
import { csv } from "@/lib/csv";
import { t } from "@/lib/i18n";
import { useEditLearning } from "./queries";

// the shared field rules, with keywords and technologies typed as comma-separated lines
const formSchema = z.object({
  title: learningFields.title,
  body: learningFields.body,
  keywords: z.string().transform(csv).pipe(learningFields.keywords),
  technologies: z.string().transform(csv).pipe(learningFields.technologies),
});

const fields = [
  { name: "title", label: t("learning.field.title") },
  { name: "body", label: t("learning.field.body"), rows: 8, description: t("field.markdown") },
  { name: "keywords", label: t("task.field.keywords"), description: t("field.csv") },
  { name: "technologies", label: t("task.field.technologies"), description: t("field.csv") },
];

/** Owner: the Edit button of a learning and its dialog. */
export function LearningEditDialog({ learning }: { learning: Learning }) {
  const edit = useEditLearning(learning.id);
  return (
    <EditDialog
      label={t("learning.edit.label", { title: learning.title })}
      buttonLabel={t("learning.edit")}
      title={t("learning.edit.title")}
      values={{
        title: learning.title,
        body: learning.body,
        keywords: learning.keywords.join(", "),
        technologies: learning.technologies.map((x) => x.name).join(", "),
      }}
      schema={formSchema}
      fields={fields}
      save={edit}
    />
  );
}
