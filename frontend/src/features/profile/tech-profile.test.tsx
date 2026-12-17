import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { techUsage } from "@/test/fixtures";
import { reply, replyError, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { TechProfile } from "./tech-profile";

describe("TechProfile", () => {
  it("shows first and last use, tasks per month as a table too, and what it is used with", async () => {
    server.use(reply("get", "/technologies/1/usage", techUsage));
    await renderPage(<TechProfile id={1} />);
    const section = await screen.findByRole("region", { name: "Over time" });
    expect(await within(section).findByText("First used")).toBeInTheDocument();
    expect(section).toHaveTextContent("Oct 4, 2026");
    const months = within(section).getByRole("table", { name: "Tasks per month" });
    expect(within(months).getByRole("row", { name: "Dec 2026 5" })).toBeInTheDocument();
    const related = within(section).getByRole("list", { name: "Used together with" });
    expect(within(related).getByRole("link", { name: /TypeScript.*4 shared tasks/ })).toHaveAttribute(
      "href",
      "/tech/3",
    );
  });

  it("follows the page's year, says when it was never used, and shows errors", async () => {
    let asked: URLSearchParams | undefined;
    server.use(
      http.get("*/api/technologies/1/usage", ({ request }) => {
        asked = new URL(request.url).searchParams;
        return HttpResponse.json({ ...techUsage, first_used: null, last_used: null, months: [], related: [] });
      }),
    );
    const { unmount } = await renderPage(<TechProfile id={1} year={2025} />);
    expect(await screen.findByText("Not used in a task or learning yet.")).toBeInTheDocument();
    expect(asked?.get("from")).toBe("2025-01-01");
    expect(asked?.get("to")).toBe("2025-12-31");
    unmount();
    server.use(replyError("get", "/technologies/1/usage", 404, "technology 1 not found"));
    await renderPage(<TechProfile id={1} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("technology 1 not found");
  });
});
