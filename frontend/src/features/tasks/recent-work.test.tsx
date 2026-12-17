import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { recent, reader } from "@/test/fixtures";
import { pending, reply, replyError, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { RecentWork } from "./recent-work";

describe("RecentWork", () => {
  it("shows skeletons while loading", async () => {
    server.use(pending("get", "/tasks/recent"));
    await renderPage(<RecentWork />);
    expect(await screen.findByRole("status", { name: "Loading…" })).toBeInTheDocument();
  });

  it("groups tasks by week and repository and pages back", async () => {
    server.use(reply("get", "/tasks/recent", recent));
    await renderPage(<RecentWork />);
    const week = await screen.findByRole("region", { name: /Week of/ });
    expect(within(week).getByRole("heading", { level: 3, name: "northwind-shop/storefront" })).toBeInTheDocument();
    const link = within(week).getByRole("link", { name: "Fix duplicated promotions in the cart after login" });
    expect(link).toHaveAttribute("href", "/task/1");
    expect(within(week).getByText("1 learning")).toBeInTheDocument();
    expect(within(week).getByRole("link", { name: "SFRA" })).toHaveAttribute("href", "/tech/1");
    expect(screen.getByRole("link", { name: "Show older weeks" })).toHaveAttribute("href", "/?before=2026-12-07");
  });

  it("says when nothing is recorded, with the way to Settings for the owner only", async () => {
    server.use(reply("get", "/tasks/recent", { weeks: [], next_before: null }));
    const { unmount } = await renderPage(<RecentWork />);
    expect(await screen.findByText("Nothing recorded yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings?step=6");
    unmount();
    await renderPage(<RecentWork />, { me: reader });
    expect(await screen.findByText("Nothing recorded yet")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
  });

  it("shows the error and tries again", async () => {
    server.use(replyError("get", "/tasks/recent", 500, "database is locked"));
    const { user } = await renderPage(<RecentWork />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load this: database is locked");
    server.use(reply("get", "/tasks/recent", recent));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: /Fix duplicated promotions/ })).toBeInTheDocument();
  });
});
