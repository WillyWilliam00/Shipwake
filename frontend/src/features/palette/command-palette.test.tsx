import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { reader, searchResult, techList } from "@/test/fixtures";
import { reply, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { CommandPalette } from "./command-palette";

describe("CommandPalette", () => {
  it("opens with Ctrl+K, finds tasks and technologies as you type, and goes there with Enter", async () => {
    server.use(
      reply("get", "/search", { query: "node", results: [searchResult] }),
      reply("get", "/technologies", techList),
    );
    const { user, router } = await renderPage(<CommandPalette />);
    await user.keyboard("{Control>}k{/Control}");
    const palette = await screen.findByRole("dialog", { name: "Command palette" });
    await user.keyboard("node");
    expect(await within(palette).findByRole("option", { name: /Retry failed payment webhooks/ })).toBeInTheDocument();
    expect(within(palette).getByRole("option", { name: /Node\.js/ })).toBeInTheDocument();
    // the first item (a technology) is selected: Enter opens it
    await user.keyboard("{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/tech/2"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("offers the owner's actions to the owner only", async () => {
    const { user, unmount } = await renderPage(<CommandPalette />);
    await user.click(await screen.findByRole("button", { name: /Search or jump to/ }));
    expect(await screen.findByRole("option", { name: "Go to settings" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Collect new work from GitHub" })).toBeInTheDocument();
    unmount();
    const second = await renderPage(<CommandPalette />, { me: reader });
    await second.user.click(await screen.findByRole("button", { name: /Search or jump to/ }));
    expect(await screen.findByRole("option", { name: "Go to technologies" })).toBeInTheDocument();
    // the profile is for readers too
    expect(screen.getByRole("option", { name: "Go to your profile" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Go to settings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Collect new work from GitHub" })).not.toBeInTheDocument();
  });

  it("starts a collect for the owner", async () => {
    server.use(
      reply("post", "/collect", {
        running: false,
        since: null,
        repos_done: 5,
        current: null,
        errors: [],
        result: {
          since: "2026-12-16",
          first_collect: null,
          repos: 5,
          prs: 2,
          commits: 1,
          skipped: 0,
          pending: 3,
          awaiting_approval: [],
          errors: [],
        },
      }),
      reply("get", "/activity", {
        active: false,
        queue: { pending: 3, awaiting_approval: 0, done: 0, skipped: 0, last_recorded: null, eta_seconds: null },
        collect: null,
        counters: {},
      }),
      reply("get", "/setup", {}),
    );
    const { user } = await renderPage(<CommandPalette />);
    await user.keyboard("{Control>}k{/Control}");
    await user.click(await screen.findByRole("option", { name: "Collect new work from GitHub" }));
    expect(await screen.findByText("Queued 2 PRs and 1 commits from 5 repositories.")).toBeInTheDocument();
  });
});
