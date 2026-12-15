import type { QueryClient } from "@tanstack/react-query";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import { Toaster } from "@/components/ui/sonner";

// Devtools load in development only and are left out of the production bundle.
const Devtools = import.meta.env.DEV ? lazy(() => import("@/components/devtools")) : () => null;

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: RootLayout,
});

function RootLayout() {
  return (
    <>
      <main className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
        <Outlet />
      </main>
      <Toaster />
      <Suspense>
        <Devtools />
      </Suspense>
    </>
  );
}
