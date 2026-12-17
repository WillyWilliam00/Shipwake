import { useRouterState } from "@tanstack/react-router";
import { act, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { searchResult } from "@/test/fixtures";
import { reply, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { SearchPage } from "./search-page";

/** The page as its route renders it: `q` from the address. */
function Routed() {
  const q = useRouterState({ select: (s) => (s.location.search as { q?: string }).q });
  return <SearchPage q={q ?? ""} />;
}

describe("SearchPage", () => {
  it("explains what it searches before anything is typed", async () => {
    await renderPage(<SearchPage q="" />, { path: "/search" });
    expect(await screen.findByRole("searchbox", { name: "Search tasks and learnings" })).toHaveFocus();
    expect(screen.getByText(/Aliases work/)).toBeInTheDocument();
  });

  it("searches as you type, marks the matches and keeps the query in the address", async () => {
    const queries: string[] = [];
    server.use(
      http.get("*/api/search", ({ request }) => {
        const q = new URL(request.url).searchParams.get("q") ?? "";
        queries.push(q);
        return HttpResponse.json({ query: q, results: [searchResult] });
      }),
    );
    const { user, router } = await renderPage(<SearchPage q="" />, { path: "/search" });
    await user.type(await screen.findByRole("searchbox"), "webhook");
    expect(await screen.findByText("1 result for “webhook”")).toHaveAttribute("role", "status");
    expect(screen.getByText("webhook", { selector: "mark" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Retry failed payment webhooks" })).toHaveAttribute("href", "/task/3");
    expect(screen.getByRole("link", { name: "northwind-shop/payments-api#230" })).toBeInTheDocument();
    // debounced: one request for the whole word
    expect(queries).toEqual(["webhook"]);
    await waitFor(() => expect(router.state.location.search).toEqual({ q: "webhook" }));
  });

  it("says when nothing matches", async () => {
    server.use(reply("get", "/search", { query: "zzz", results: [] }));
    await renderPage(<SearchPage q="zzz" />, { path: "/search?q=zzz" });
    expect(await screen.findByText("No results for “zzz”")).toBeInTheDocument();
  });

  it("follows the address: Back and Forward put their query in the box", async () => {
    server.use(
      http.get("*/api/search", ({ request }) =>
        HttpResponse.json({ query: new URL(request.url).searchParams.get("q") ?? "", results: [searchResult] }),
      ),
    );
    const { user, router } = await renderPage(<Routed />, { path: "/search" });
    const box = await screen.findByRole("searchbox");
    await user.type(box, "webhook");
    await waitFor(() => expect(router.state.location.search).toEqual({ q: "webhook" }));
    // a link to another query, as the palette's "Go to search" makes
    await act(() => router.navigate({ to: "/search", search: { q: "cache" } }));
    expect(box).toHaveValue("cache");
    act(() => router.history.back());
    await waitFor(() => expect(box).toHaveValue("webhook"));
    act(() => router.history.forward());
    await waitFor(() => expect(box).toHaveValue("cache"));
    // the address keeps the query Forward brought back, once the debounce is over too
    await new Promise((r) => setTimeout(r, 300));
    expect(router.state.location.search).toEqual({ q: "cache" });
    expect(box).toHaveValue("cache");
  });
});
