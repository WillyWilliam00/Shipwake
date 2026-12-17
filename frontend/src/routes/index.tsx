import { createFileRoute, redirect } from "@tanstack/react-router";
import { z } from "zod";
import { PageHeading } from "@/components/page-heading";
import { meQuery } from "@/features/session/use-me";
import { recentQuery } from "@/features/tasks/queries";
import { RecentWork } from "@/features/tasks/recent-work";
import { Stats } from "@/features/tasks/stats";
import { t } from "@/lib/i18n";

export const Route = createFileRoute("/")({
  validateSearch: z.object({ before: z.string().optional().catch(undefined) }),
  // the owner's first visit goes to the setup wizard (never in demo mode)
  loaderDeps: ({ search }) => ({ before: search.before }),
  beforeLoad: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (me.role === "owner" && !me.setup_done && !me.demo) throw redirect({ to: "/setup", replace: true });
  },
  loader: ({ context, deps }) => void context.queryClient.prefetchQuery(recentQuery(deps.before)),
  component: HomePage,
});

function HomePage() {
  const { before } = Route.useSearch();
  return (
    <>
      <PageHeading title={t("home.title")}>
        <Stats />
      </PageHeading>
      <RecentWork before={before} />
    </>
  );
}
