import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { dayWork, heatmap, profile, reader } from "@/test/fixtures";
import { pending, reply, replyError, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { profileSearchSchema, rangeOf, type ProfileSearch } from "./period";
import { ProfilePage } from "./profile-page";

const today = new Date("2026-12-29T15:00:00Z");
const search = (over: Partial<ProfileSearch> = {}): ProfileSearch => ({ ...profileSearchSchema.parse({}), ...over });

/** The profile page with the invented fixtures; `onChange` receives what would go to the URL. */
async function show(over: Partial<ProfileSearch> = {}, me = reader) {
  const onChange = vi.fn();
  const page = await renderPage(<ProfilePage search={search(over)} onChange={onChange} today={today} />, { me });
  return { ...page, onChange };
}

describe("period", () => {
  it("counts presets back from today and reads custom ranges either way round", () => {
    expect(rangeOf({ period: "30d" }, today)).toEqual({ from: "2026-11-30", to: "2026-12-29" });
    expect(rangeOf({ period: "12m" }, today)).toEqual({ from: "2025-12-30", to: "2026-12-29" });
    expect(rangeOf({ period: "all" }, today)).toEqual({ from: undefined, to: "2026-12-29" });
    expect(rangeOf({ period: "12m", from: "2026-03-01", to: "2026-01-01" }, today)).toEqual({
      from: "2026-01-01",
      to: "2026-03-01",
    });
    // invalid values in the URL fall back to the defaults
    expect(profileSearchSchema.parse({ period: "5y", by: "lines", tech: -1, day: "yesterday" })).toEqual({
      period: "12m",
      by: "tasks",
    });
  });
});

describe("ProfilePage", () => {
  it("shows the period's totals, technologies by kind with their trend, and where the work went", async () => {
    let asked: URLSearchParams | undefined;
    server.use(
      http.get("*/api/profile", ({ request }) => {
        asked = new URL(request.url).searchParams;
        return HttpResponse.json(profile);
      }),
      reply("get", "/activity/heatmap", heatmap),
    );
    await show({ period: "3m" });
    expect(await screen.findByRole("heading", { level: 1, name: "Your profile" })).toBeInTheDocument();
    expect(asked?.get("from")).toBe("2026-09-30");
    expect(asked?.get("to")).toBe("2026-12-29");
    const totals = await screen.findByLabelText("Totals");
    expect(within(totals).getByText("Tasks").nextSibling).toHaveTextContent("12");
    expect(totals).toHaveTextContent("+4 vs the previous period");
    expect(totals).toHaveTextContent("same as the previous period");
    expect(totals).toHaveTextContent("−2 vs the previous period");

    const tools = screen.getByRole("table", { name: "Tools" });
    expect(within(tools).getByRole("link", { name: "Vitest" })).toHaveAttribute("href", "/tech/4");
    expect(within(tools).getByText("New")).toBeInTheDocument();
    // what faded is listed too, with words and not only an icon
    expect(within(tools).getByRole("row", { name: /Webpack/ })).toHaveTextContent("Fading");
    expect(screen.getByRole("table", { name: "Frameworks" })).toHaveTextContent("Growing");
    expect(screen.getByRole("progressbar", { name: "northwind-shop/storefront: 9 tasks, 75%" })).toBeInTheDocument();
  });

  it("puts the period in the URL and keeps a custom range", async () => {
    server.use(reply("get", "/profile", profile), reply("get", "/activity/heatmap", heatmap));
    const { user, onChange } = await show();
    await user.click(await screen.findByRole("radio", { name: "All time" }));
    expect(onChange).toHaveBeenLastCalledWith({ period: "all", from: undefined, to: undefined, day: undefined });
    await user.click(screen.getByRole("radio", { name: "Custom range" }));
    await user.clear(screen.getByLabelText("From"));
    await user.type(screen.getByLabelText("From"), "2026-01-01");
    await user.click(screen.getByRole("button", { name: "Show" }));
    expect(onChange).toHaveBeenLastCalledWith({ period: "12m", from: "2026-01-01", to: "2026-12-29", day: undefined });
  });

  it("filters the heatmap and opens the work of a day", async () => {
    let asked: URLSearchParams | undefined;
    server.use(
      reply("get", "/profile", profile),
      http.get("*/api/activity/heatmap", ({ request }) => {
        asked = new URL(request.url).searchParams;
        return HttpResponse.json(heatmap);
      }),
      reply("get", "/activity/days/2026-12-15", dayWork),
    );
    const { user, onChange } = await show({
      by: "sources",
      repo: "northwind-shop/storefront",
      tech: 1,
      day: "2026-12-15",
    });
    const grid = await screen.findByRole("grid", { name: "Activity per day" });
    expect(asked?.get("by")).toBe("sources");
    expect(asked?.get("repo")).toBe("northwind-shop/storefront");
    expect(asked?.get("tech")).toBe("1");
    await user.click(within(grid).getByRole("button", { name: "Monday, October 5, 2026: 1 task" }));
    expect(onChange).toHaveBeenLastCalledWith({ day: "2026-10-05" });
    const day = await screen.findByRole("region", { name: "Work on Tuesday, December 15, 2026" });
    expect(await within(day).findByRole("link", { name: dayWork.tasks[0].title })).toHaveAttribute("href", "/task/1");
    expect(within(day).getByRole("link", { name: "northwind-shop/storefront#512" })).toHaveAttribute(
      "href",
      "https://github.com/northwind-shop/storefront/pull/512",
    );
    await user.click(within(day).getByRole("button", { name: "Close the day" }));
    expect(onChange).toHaveBeenLastCalledWith({ day: undefined });
    await user.click(screen.getByRole("radio", { name: "Tasks" }));
    expect(onChange).toHaveBeenLastCalledWith({ by: "tasks" });
  });

  it("shows a skeleton while loading, an empty state and errors", async () => {
    server.use(pending("get", "/profile"));
    const { unmount } = await show();
    expect(await screen.findByRole("status", { name: "Loading…" })).toBeInTheDocument();
    unmount();

    const empty = { ...profile, totals: { ...profile.totals, tasks: 0, learnings: 0 }, technologies: [], repos: [] };
    server.use(reply("get", "/profile", empty));
    const second = await show();
    expect(await screen.findByText("No recorded work in this period")).toBeInTheDocument();
    second.unmount();

    server.use(replyError("get", "/profile", 400, "from: must not be after to"));
    await show();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load this: from: must not be after to");
  });
});
