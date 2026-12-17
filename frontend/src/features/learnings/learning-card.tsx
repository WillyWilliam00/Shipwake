import type { Learning } from "@shipwake/shared";
import { Link } from "@tanstack/react-router";
import { Trash2Icon } from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Markdown } from "@/components/markdown";
import { Meta, Ticket } from "@/components/meta";
import { TechChips } from "@/components/tech-chips";
import { Time } from "@/components/time";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useIsOwner } from "@/features/session/use-me";
import { t } from "@/lib/i18n";
import { LearningEditDialog } from "./learning-edit-dialog";
import { useDeleteLearning } from "./queries";

/** A learning with its text (markdown); the owner can edit or delete it. `showTask`: link to the task it came from. */
export function LearningCard({ learning, showTask = true }: { learning: Learning; showTask?: boolean }) {
  const owner = useIsOwner();
  const remove = useDeleteLearning();
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>
          <h3 className="text-base leading-snug">{learning.title}</h3>
        </CardTitle>
        {owner && (
          <CardAction className="flex flex-wrap gap-1">
            <LearningEditDialog learning={learning} />
            <ConfirmDialog
              trigger={
                <Button variant="ghost" size="sm" aria-label={t("learning.delete.label", { title: learning.title })}>
                  <Trash2Icon data-icon="inline-start" />
                  {t("learning.delete")}
                </Button>
              }
              title={t("learning.delete.title")}
              confirm={t("learning.delete")}
              onConfirm={() => remove.mutate(learning)}
            >
              <p>{t("learning.delete.lead", { title: learning.title })}</p>
            </ConfirmDialog>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <Markdown>{learning.body}</Markdown>
      </CardContent>
      <CardFooter className="flex flex-col items-start gap-2">
        <Meta>
          {showTask && learning.task_id && (
            <Link to="/task/$id" params={{ id: String(learning.task_id) }} className="underline underline-offset-4">
              {learning.task_title ?? `#${learning.task_id}`}
            </Link>
          )}
          {showTask && <Ticket ticket={learning.ticket} />}
          {learning.repo && <span className="break-all">{learning.repo}</span>}
          <Time iso={learning.learned_at} />
        </Meta>
        <TechChips techs={learning.technologies} />
      </CardFooter>
    </Card>
  );
}
