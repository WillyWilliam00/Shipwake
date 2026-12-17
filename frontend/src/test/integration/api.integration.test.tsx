// The UI against the real API in the same process: the hc client's fetch is the Hono app's `app.request`, on a
// temporary copy of the demo database (invented data). Nothing is mocked between the components and SQLite.
import { demoApi, type DemoApi } from "@shipwake/backend/testing";
import { meSchema, repoListSchema, techListSchema, ignoredListSchema } from "@shipwake/shared";
import { screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ActivityStatus } from "@/features/activity/activity-status";
import { profileSearchSchema } from "@/features/profile/period";
import { ProfilePage } from "@/features/profile/profile-page";
import { RepoApprovals } from "@/features/repos/repo-approvals";
import { SearchPage } from "@/features/search/search-page";
import { RecentWork } from "@/features/tasks/recent-work";
import { TechList } from "@/features/tech/tech-list";
import { api, read, setApiTransport } from "@/lib/api";
import { renderPage } from "@/test/render";

let backend: DemoApi;

beforeEach(() => {
  backend = demoApi();
  setApiTransport(backend.request);
});

afterEach(() => {
  setApiTransport((input, init) => fetch(input, init));
  backend.close();
});

const me = () => read(api.me.$get(), meSchema);
const techNames = async () =>
  (await read(api.technologies.$get({ query: {} }), techListSchema)).technologies.map((x) => x.name);

/** The technologies page as the owner, once its review of new technologies is on screen. */
async function techPage() {
  const page = await renderPage(<TechList view={{ sort: "tasks", desc: true }} onChange={() => {}} />, {
    me: await me(),
  });
  return { ...page, review: await screen.findByRole("region", { name: "New, to review" }) };
}

describe("with the real API", () => {
  it("“Not a technology” reaches the database and the name is remembered", async () => {
    const { user, review } = await techPage();
    await user.click(within(review).getByRole("button", { name: "zsh is not a technology" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Not a technology" }));
    expect(await screen.findByText("zsh removed; it will not come back as a technology.")).toBeInTheDocument();
    expect(await techNames()).not.toContain("zsh");
    const { ignored } = await read(api.technologies.ignored.$get(), ignoredListSchema);
    expect(ignored.map((x) => x.name)).toContain("zsh");
  });

  it("“Where from?” lists the tasks and their pull requests and commits", async () => {
    const { user, review } = await techPage();
    await user.click(within(review).getByRole("button", { name: "Where does pino come from?" }));
    const dialog = screen.getByRole("dialog", { name: "Where “pino” comes from" });
    expect(await within(dialog).findByRole("heading", { name: /Tasks tagged with it \(\d+\)/ })).toBeInTheDocument();
    expect(within(dialog).getAllByRole("link", { name: /^northwind-shop\/[\w-]+[#@]\w+$/ }).length).toBeGreaterThan(0);
  });

  it("search finds tasks with marked snippets, technology aliases included", async () => {
    await renderPage(<SearchPage q="webhook" />, { me: await me(), path: "/search?q=webhook" });
    expect(await screen.findByText(/results? for “webhook”/)).toBeInTheDocument();
    expect(screen.getAllByText(/webhook/i, { selector: "mark" }).length).toBeGreaterThan(0);
  });

  it("approving a repository moves it out of the notice and approves it in the database", async () => {
    const { user } = await renderPage(<RepoApprovals />, { me: await me() });
    await user.click(await screen.findByRole("button", { name: "Keep northwind-shop/admin-tools" }));
    expect(
      await screen.findByText("northwind-shop/admin-tools kept: its work goes to your agent."),
    ).toBeInTheDocument();
    const { repos } = await read(api.repos.$get(), repoListSchema);
    expect(repos.find((r) => r.name === "northwind-shop/admin-tools")?.state).toBe("approved");
    expect(screen.queryByText("New repositories awaiting approval")).not.toBeInTheDocument();
  });

  it("activity polling picks up a task recorded through the CLI's services", async () => {
    await renderPage(
      <>
        <ActivityStatus />
        <RecentWork />
      </>,
      { me: await me() },
    );
    await screen.findByRole("region", { name: "Live progress" });
    const title = "Show delivery dates on the order confirmation";
    expect(screen.queryByText(title)).not.toBeInTheDocument();
    backend.record({
      task: {
        repo: "northwind-shop/storefront",
        ticket: "NW-900",
        title,
        summary: "The confirmation page now shows the expected delivery date of each shipment.",
      },
      sources: [{ repo: "northwind-shop/storefront", kind: "pr", ref: "900", merged_at: new Date().toISOString() }],
    });
    // the activity counters moved: the home's query is refetched within a poll (1 s while active)
    expect(await screen.findByRole("link", { name: title }, { timeout: 4000 })).toBeInTheDocument();
  });
});

/** The profile page with its search params in state, as the route keeps them in the URL. */
function Profile() {
  const [search, setSearch] = useState(profileSearchSchema.parse({}));
  return <ProfilePage search={search} onChange={(next) => setSearch((prev) => ({ ...prev, ...next }))} />;
}

describe("the profile with the real API", () => {
  it("counts a year of demo work and opens a day of the heatmap", async () => {
    const { user } = await renderPage(<Profile />, { me: await me() });
    const totals = await screen.findByLabelText("Totals");
    expect(Number(within(totals).getByText("Tasks").nextSibling?.textContent)).toBeGreaterThanOrEqual(50);
    expect(screen.getByRole("table", { name: "Languages" })).toHaveTextContent("TypeScript");
    const grid = await screen.findByRole("grid", { name: "Activity per day" });
    const busy = within(grid).getAllByRole("button", { name: /: [1-9]\d* tasks?$/ });
    expect(busy.length).toBeGreaterThan(40);
    await user.click(busy[busy.length - 1]);
    const work = await screen.findByRole("region", { name: /^Work on / });
    const sources = await within(work).findAllByRole("link", { name: /^northwind-shop\/[\w-]+[#@]\w+$/ });
    expect(sources.length).toBeGreaterThan(0);
  });
});
