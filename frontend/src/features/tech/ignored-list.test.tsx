import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { reply, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { IgnoredList } from "./ignored-list";

const ignored = { name: "Team Phoenix", aliases: ["phoenix"], ignored_at: "2026-12-01T10:00:00Z" };

describe("IgnoredList", () => {
  it("says when no name is ignored", async () => {
    server.use(reply("get", "/technologies/ignored", { ignored: [] }));
    await renderPage(<IgnoredList />);
    expect(await screen.findByText("No names marked “Not a technology”.")).toBeInTheDocument();
  });

  it("undoes a “Not a technology”", async () => {
    let undone = false;
    server.use(
      http.get("*/api/technologies/ignored", () => HttpResponse.json({ ignored: undone ? [] : [ignored] })),
      http.delete("*/api/technologies/ignored/:name", ({ params }) => {
        undone = params.name === "Team Phoenix";
        return HttpResponse.json({ unignored: "Team Phoenix", names: ["Team Phoenix", "phoenix"] });
      }),
    );
    const { user } = await renderPage(<IgnoredList />);
    expect(await screen.findByText("also: phoenix")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Let Team Phoenix be a technology again" }));
    await waitFor(() => expect(screen.queryByText("Team Phoenix")).not.toBeInTheDocument());
    expect(await screen.findByText("Team Phoenix can be a technology again.")).toBeInTheDocument();
  });
});
