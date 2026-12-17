import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { pendingRepo } from "@/test/fixtures";
import { reply, replyError, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { RepoApprovals } from "./repo-approvals";

describe("RepoApprovals", () => {
  it("shows nothing when no repository waits", async () => {
    server.use(reply("get", "/repos", { repos: [{ ...pendingRepo, state: "approved" }] }));
    const { client } = await renderPage(<RepoApprovals />);
    await waitFor(() => expect(client.getQueryData(["repos"])).toBeDefined());
    expect(screen.queryByText("New repositories awaiting approval")).not.toBeInTheDocument();
  });

  it("keeps a repository: it leaves the notice at once, a toast confirms", async () => {
    let decided = false;
    server.use(
      http.get("*/api/repos", () =>
        HttpResponse.json({ repos: [{ ...pendingRepo, state: decided ? "approved" : "pending-approval" }] }),
      ),
      http.post("*/api/repos/northwind-shop/admin-tools/approve", () => {
        decided = true;
        return HttpResponse.json({ repo: pendingRepo.name, state: "approved", queued: 4, config_changed: true });
      }),
    );
    const { user } = await renderPage(<RepoApprovals />);
    expect(await screen.findByText("New repositories awaiting approval")).toBeInTheDocument();
    expect(screen.getByText("3 PRs, 1 commits")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: `Keep ${pendingRepo.name}` }));
    await waitFor(() => expect(screen.queryByText("New repositories awaiting approval")).not.toBeInTheDocument());
    expect(await screen.findByText(`${pendingRepo.name} kept: its work goes to your agent.`)).toBeInTheDocument();
  });

  it("brings the repository back with the reason when excluding fails", async () => {
    server.use(
      reply("get", "/repos", { repos: [pendingRepo] }),
      replyError("post", "/repos/northwind-shop/admin-tools/exclude", 400, "config is read-only"),
    );
    const { user } = await renderPage(<RepoApprovals />);
    await user.click(await screen.findByRole("button", { name: `Exclude ${pendingRepo.name}` }));
    expect(await screen.findByText("config is read-only")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Exclude ${pendingRepo.name}` })).toBeInTheDocument();
  });
});
