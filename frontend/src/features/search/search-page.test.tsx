import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { searchResult } from "@/test/fixtures";
import { reply, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { SearchPage } from "./search-page";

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
});
