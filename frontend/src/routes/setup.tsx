import { createFileRoute } from "@tanstack/react-router";
import { NotFound } from "@/components/not-found";
import { setupQuery } from "@/features/setup/queries";
import { setupSearch } from "@/features/setup/search";
import { SetupWizard } from "@/features/setup/setup-wizard";
import { useIsOwner } from "@/features/session/use-me";

export const Route = createFileRoute("/setup")({
  validateSearch: setupSearch,
  loader: ({ context }) => void context.queryClient.prefetchQuery(setupQuery),
  component: function Setup() {
    const { step } = Route.useSearch();
    // readers never see the owner's screens
    return useIsOwner() ? <SetupWizard mode="/setup" step={step} /> : <NotFound />;
  },
});
