import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet, useRouter } from "@tanstack/react-router";
import { lazy, Suspense, useEffect } from "react";
import { QueryError } from "@/components/query-error";
import { Toaster } from "@/components/ui/sonner";
import { ActivityStatus } from "@/features/activity/activity-status";
import { CommandPalette } from "@/features/palette/command-palette";
import { meQuery } from "@/features/session/use-me";
import { SiteFooter } from "@/features/shell/site-footer";
import { OwnerNotice } from "@/features/shell/owner-notice";
import { SiteHeader } from "@/features/shell/site-header";
import { t } from "@/lib/i18n";

// Devtools load in development only and are left out of the production bundle.
const Devtools = import.meta.env.DEV ? lazy(() => import("@/components/devtools")) : () => null;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  // who is calling decides what every page shows (owner or reader)
  loader: ({ context }) => context.queryClient.ensureQueryData(meQuery),
  component: RootLayout,
  errorComponent: ({ error, reset }) => (
    <main className="mx-auto max-w-4xl p-6">
      <QueryError error={error instanceof Error ? error : new Error(String(error))} retry={reset} />
    </main>
  ),
});

/** After a client-side navigation, focus moves to the page (as a full page load would), not to the old link. */
function useFocusOnNavigate() {
  const router = useRouter();
  useEffect(
    () =>
      router.subscribe("onResolved", (event) => {
        if (event.fromLocation && event.pathChanged) document.getElementById("main")?.focus({ preventScroll: true });
      }),
    [router],
  );
}

function RootLayout() {
  useFocusOnNavigate();
  return (
    <div className="flex min-h-svh flex-col">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-background px-3 py-2 focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        {t("app.skip")}
      </a>
      <SiteHeader actions={<CommandPalette />} />
      <ActivityStatus />
      <OwnerNotice />
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-6 outline-none sm:px-6"
      >
        <Outlet />
      </main>
      <SiteFooter />
      <Toaster />
      <Suspense>
        <Devtools />
      </Suspense>
    </div>
  );
}
