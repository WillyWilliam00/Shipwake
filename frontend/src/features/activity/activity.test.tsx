import { QueryClient } from "@tanstack/react-query";
import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { activity } from "@/test/fixtures";
import { reply, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { ActivityStatus } from "./activity-status";
import { invalidateChanged } from "./use-activity";

describe("invalidateChanged", () => {
  it("refetches only the queries of the areas whose counter moved", () => {
    const client = new QueryClient();
    const spy = vi.spyOn(client, "invalidateQueries").mockResolvedValue();
    const before = activity();
    invalidateChanged(client, before, before);
    expect(spy).not.toHaveBeenCalled();
    invalidateChanged(client, before, activity({ counters: { ...before.counters, repos: 2 } }));
    expect(spy.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([["repos"], ["setup"]]);
    // the first answer has nothing to compare with
    spy.mockClear();
    invalidateChanged(client, undefined, before);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("ActivityStatus", () => {
  it("shows nothing while idle", async () => {
    server.use(reply("get", "/activity", activity()));
    await renderPage(<ActivityStatus />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("region", { name: "Live progress" })).not.toBeInTheDocument();
  });

  it("shows the queue as the agent records it: done of total, time left, the last recorded task", async () => {
    server.use(
      reply(
        "get",
        "/activity",
        activity({
          active: true,
          queue: {
            pending: 3,
            awaiting_approval: 0,
            done: 6,
            skipped: 1,
            eta_seconds: 150,
            last_recorded: {
              task_id: 4,
              title: "Cache product tiles per currency",
              recorded_at: "2026-12-17T10:00:00Z",
            },
          },
        }),
      ),
    );
    await renderPage(<ActivityStatus />);
    const region = await screen.findByRole("region", { name: "Live progress" });
    expect(region).toHaveTextContent("Recording: 7 of 10");
    expect(region).toHaveTextContent("about 3 min left");
    expect(screen.getByRole("progressbar", { name: "Sources recorded by your agent" })).toHaveAttribute(
      "aria-valuetext",
      "7 / 10",
    );
    expect(screen.getByRole("link", { name: "Cache product tiles per currency" })).toHaveAttribute("href", "/task/4");
  });

  it("shows a running collection: repository, repositories done of total, PRs and commits found", async () => {
    server.use(
      reply(
        "get",
        "/activity",
        activity({
          active: true,
          collect: {
            id: 1,
            status: "running",
            since: "6m",
            started_at: "2026-12-17T10:00:00Z",
            finished_at: null,
            updated_at: "2026-12-17T10:01:00Z",
            current: "northwind-shop/storefront",
            repos_done: 2,
            repos_total: 5,
            prs: 31,
            commits: 4,
            skipped: 0,
            errors: 0,
            error: null,
            first_collect: null,
          },
        }),
      ),
    );
    await renderPage(<ActivityStatus />);
    const region = await screen.findByRole("region", { name: "Live progress" });
    expect(region).toHaveTextContent("Collecting from GitHub: 2 of 5 repositories");
    expect(region).toHaveTextContent("31 PRs and 4 commits found");
    expect(region).toHaveTextContent("now northwind-shop/storefront");
  });
});
