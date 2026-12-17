import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { EmptyState } from "./empty-state";
import { PageHeading } from "./page-heading";

/** An unknown address, or a record that does not exist (any more). */
export function NotFound() {
  return (
    <>
      <PageHeading title={t("error.notfound")} />
      <EmptyState
        title={t("error.notfound")}
        action={
          <Button asChild variant="outline">
            <Link to="/">{t("error.home")}</Link>
          </Button>
        }
      >
        {t("error.notfound.lead")}
      </EmptyState>
    </>
  );
}
