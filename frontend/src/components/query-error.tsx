import { CircleAlertIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

/** A query that failed: what went wrong and a way to try again. */
export function QueryError({ error, retry }: { error: Error; retry?: () => unknown }) {
  return (
    <Alert variant="destructive" role="alert">
      <CircleAlertIcon />
      <AlertTitle>{t("error.load", { message: error.message })}</AlertTitle>
      {retry && (
        <AlertDescription>
          <Button variant="outline" size="sm" onClick={() => void retry()}>
            {t("error.retry")}
          </Button>
        </AlertDescription>
      )}
    </Alert>
  );
}
