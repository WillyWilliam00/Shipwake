import { createFileRoute } from "@tanstack/react-router";
import { NotFound } from "@/components/not-found";
import { setupQuery } from "@/features/setup/queries";
import { setupSearch } from "@/features/setup/search";
import { SetupWizard } from "@/features/setup/setup-wizard";
import { UpdateSetting } from "@/features/setup/update-setting";
import { useIsOwner } from "@/features/session/use-me";
import { IgnoredList } from "@/features/tech/ignored-list";

export const Route = createFileRoute("/settings")({
  validateSearch: setupSearch,
  loader: ({ context }) => void context.queryClient.prefetchQuery(setupQuery),
  component: function Settings() {
    const { step } = Route.useSearch();
    if (!useIsOwner()) return <NotFound />;
    return (
      <>
        <SetupWizard mode="/settings" step={step} />
        <UpdateSetting />
        <IgnoredList />
      </>
    );
  },
});
