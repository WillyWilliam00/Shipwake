import type { Me } from "@shipwake/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { Toaster } from "@/components/ui/sonner";
import { meQuery } from "@/features/session/use-me";
import { owner } from "./fixtures";
import { reply, server } from "./msw";

/** A QueryClient without retries, so failures show up at once. */
const testQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });

/**
 * Renders `ui` as the page at `path`, with a router (links, search params), a QueryClient that already knows who is
 * calling (`me`: the owner by default) and the toaster.
 */
export async function renderPage(
  ui: ReactNode,
  { me = owner, path = "/", client = testQueryClient() }: { me?: Me; path?: string; client?: QueryClient } = {},
) {
  client.setQueryData(meQuery.queryKey, me);
  // writes make the totals stale: who is calling does not change
  server.use(reply("get", "/me", me));
  const root = createRootRoute({
    component: () => (
      <>
        <Outlet />
        <Toaster />
      </>
    ),
  });
  const page = createRoute({ getParentRoute: () => root, path: "$", component: () => ui });
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  const user = userEvent.setup();
  const result = render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...result, user, client, router };
}
