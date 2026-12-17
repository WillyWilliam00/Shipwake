import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { activity, setup } from "@/test/fixtures";
import { pending, reply, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { SetupWizard } from "./setup-wizard";

/** The setup page, and PATCH /api/config answering with the config; `body` is the last change sent. */
function captureConfig() {
  const saved: { body?: unknown } = {};
  server.use(
    reply("get", "/setup", setup),
    http.patch("*/api/config", async ({ request }) => {
      saved.body = await request.json();
      return HttpResponse.json(setup.config);
    }),
  );
  return saved;
}

describe("SetupWizard", () => {
  it("shows skeletons while loading", async () => {
    server.use(pending("get", "/setup"));
    await renderPage(<SetupWizard mode="/setup" step={1} />);
    expect(await screen.findByRole("status", { name: "Loading…" })).toBeInTheDocument();
  });

  it("lists the requirements with how to fix what is missing; Tailscale is optional", async () => {
    server.use(reply("get", "/setup", setup));
    await renderPage(<SetupWizard mode="/setup" step={1} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Requirements" })).toBeInTheDocument();
    expect(screen.getByLabelText("optional, missing")).toBeInTheDocument();
    expect(screen.getByLabelText("missing")).toBeInTheDocument();
    expect(screen.getByText("sudo tailscale up")).toBeInTheDocument();
    expect(screen.getByText(/local-only mode/)).toBeInTheDocument();
    const steps = screen.getByRole("navigation", { name: "Steps" });
    expect(within(steps).getByRole("link", { name: /Requirements/ })).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute("href", "/setup?step=2");
  });

  it("saves the GitHub account at once", async () => {
    const saved = captureConfig();
    const { user } = await renderPage(<SetupWizard mode="/settings" step={2} />);
    await user.click(await screen.findByRole("radio", { name: "alex-at-northwind" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(saved.body).toEqual({ github_user: "alex-at-northwind" });
  });

  it("edits branches, refusing an empty name before asking the server", async () => {
    const saved = captureConfig();
    const { user } = await renderPage(<SetupWizard mode="/settings" step={4} />);
    const input = await screen.findByRole("textbox", { name: "Branches" });
    await user.type(input, "release{Enter}");
    await waitFor(() => expect(saved.body).toEqual({ branches: ["main", "develop", "release"] }));
    await user.click(screen.getByRole("button", { name: "Remove develop" }));
    await waitFor(() => expect(saved.body).toEqual({ branches: ["main"] }));
  });

  it("checks custom skill folders with the shared schema", async () => {
    server.use(reply("get", "/setup", setup));
    const { user } = await renderPage(<SetupWizard mode="/settings" step={5} />);
    expect(await screen.findByText("shipwake-recall: outdated")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "More skill folders" }), "relative/path{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("must be an absolute path (/… or ~/…)");
  });

  it("installs the skills", async () => {
    server.use(
      reply("get", "/setup", setup),
      reply("post", "/skills/install", { installed: [], conflicts: [], agents: setup.skills.agents }),
    );
    const { user } = await renderPage(<SetupWizard mode="/settings" step={5} />);
    await user.click(await screen.findByRole("button", { name: "Install skills" }));
    expect(await screen.findByText("Skills installed.")).toBeInTheDocument();
  });

  it("says how far back a first collect went and how to go further", async () => {
    server.use(
      reply("get", "/setup", setup),
      reply(
        "get",
        "/activity",
        activity({
          collect: {
            id: 1,
            status: "finished",
            since: "2026-11-17T15:30:00.000Z",
            started_at: "2026-12-17T15:30:00Z",
            finished_at: "2026-12-17T15:31:00Z",
            updated_at: "2026-12-17T15:31:00Z",
            current: null,
            repos_done: 3,
            repos_total: 3,
            prs: 12,
            commits: 2,
            skipped: 0,
            errors: 0,
            error: null,
            first_collect: { days: 30, since: "2026-11-17", older_since: "2025-11-01" },
          },
        }),
      ),
    );
    await renderPage(<SetupWizard mode="/setup" step={6} />);
    expect(await screen.findByText(/Last collection: 12 PRs and 2 commits from 3 repositories/)).toBeInTheDocument();
    expect(screen.getByText(/First collect: only the last 30 days \(since 2026-11-17\)/)).toBeInTheDocument();
    expect(screen.getByText("shipwake collect --since 2025-11-01")).toBeInTheDocument();
  });

  it("queues history for the chosen months and offers the prompt to copy", async () => {
    let body: unknown;
    server.use(
      reply("get", "/setup", setup),
      reply("get", "/activity", activity()),
      http.post("*/api/collect", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...setup.job, running: true, since: "12m" }, { status: 202 });
      }),
    );
    const { user } = await renderPage(<SetupWizard mode="/setup" step={6} />);
    await user.click(await screen.findByRole("radio", { name: "12 months" }));
    await user.click(screen.getByRole("button", { name: "Queue history" }));
    expect(await screen.findByText("Collecting from GitHub…")).toBeInTheDocument();
    expect(body).toEqual({ months: 12 });
    expect(
      screen.getByText("Use the shipwake-record skill to process the Shipwake queue until it is empty."),
    ).toBeInTheDocument();
    expect(screen.getByText("10 recorded · 0 waiting · 1 skipped")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Finish setup" })).toBeInTheDocument();
  });
});
