import { taskFields, type TaskDetail } from "@shipwake/shared";
import { z } from "zod";
import { EditDialog } from "@/components/edit-dialog";
import { csv } from "@/lib/csv";
import { t } from "@/lib/i18n";
import { useEditTask } from "./queries";

// the shared field rules, with keywords and technologies typed as comma-separated lines
const formSchema = z.object({
  title: taskFields.title,
  summary: taskFields.summary,
  problem: taskFields.problem,
  solution: taskFields.solution,
  keywords: z.string().transform(csv).pipe(taskFields.keywords),
  technologies: z
    .string()
    .transform(csv)
    .pipe(z.array(z.string().max(80)).max(30)),
});

const markdown = t("field.markdown");
const fields = [
  { name: "title", label: t("task.field.title") },
  { name: "summary", label: t("task.field.summary"), rows: 4, description: markdown },
  { name: "problem", label: t("task.field.problem"), rows: 5, description: markdown },
  { name: "solution", label: t("task.field.solution"), rows: 5, description: markdown },
  { name: "keywords", label: t("task.field.keywords"), description: t("field.csv") },
  { name: "technologies", label: t("task.field.technologies"), description: t("field.csv") },
];

/** Owner: edit a task's text, keywords and technologies (the CLI's `shipwake task edit`). */
export function TaskEditDialog({ task }: { task: TaskDetail }) {
  const edit = useEditTask(task.id);
  return (
    <EditDialog
      label={t("task.edit")}
      title={t("task.edit.title")}
      variant="outline"
      values={{
        title: task.title,
        summary: task.summary,
        problem: task.problem,
        solution: task.solution,
        keywords: task.keywords.join(", "),
        technologies: task.technologies.map((x) => x.name).join(", "),
      }}
      schema={formSchema}
      fields={fields}
      save={edit}
    />
  );
}
