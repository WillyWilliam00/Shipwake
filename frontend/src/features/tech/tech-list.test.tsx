import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { origins, reader, techList } from "@/test/fixtures";
import { pending, reply, replyError, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { TechList } from "./tech-list";
import type { TechTableView } from "./view";

function Page({ initial = {} }: { initial?: Partial<TechTableView> }) {
  const [view, setView] = useState<TechTableView>({ sort: "tasks", desc: true, ...initial });
  return <TechList view={view} onChange={(next) => setView({ ...view, ...next })} />;
}

const names = () =>
  within(screen.getByRole("table"))
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("link")[0]?.textContent);

describe("TechList", () => {
  it("shows skeletons while loading", async () => {
    server.use(pending("get", "/technologies"));
    await renderPage(<Page />);
    expect(await screen.findByRole("status", { name: "Loading…" })).toBeInTheDocument();
  });

  it("sorts and filters the table by kind and by name or alias", async () => {
    server.use(reply("get", "/technologies", techList));
    const { user } = await renderPage(<Page />);
    await screen.findByRole("table");
    expect(names()).toEqual(["SFRA", "Node.js", "Algolia", "zsh"]);
    await user.click(screen.getByRole("button", { name: "Sort by Name" }));
    expect(names()).toEqual(["Algolia", "Node.js", "SFRA", "zsh"]);
    expect(screen.getByRole("columnheader", { name: /Name/ })).toHaveAttribute("aria-sort", "ascending");
    await user.type(screen.getByLabelText("Filter by name"), "storefront");
    expect(names()).toEqual(["SFRA"]);
    await user.clear(screen.getByLabelText("Filter by name"));
    await user.type(screen.getByLabelText("Filter by name"), "nothing like it");
    expect(screen.getByText("No technology matches these filters.")).toBeInTheDocument();
  });

  it("filters by kind from the address", async () => {
    server.use(reply("get", "/technologies", techList));
    await renderPage(<Page initial={{ kind: "service" }} />);
    await screen.findByRole("table");
    expect(names()).toEqual(["Algolia"]);
  });

  it("shows the review of new technologies to the owner only", async () => {
    server.use(reply("get", "/technologies", techList));
    const { unmount } = await renderPage(<Page />);
    const review = await screen.findByRole("region", { name: "New, to review" });
    expect(within(review).getByRole("button", { name: "Keep zsh" })).toBeInTheDocument();
    unmount();
    await renderPage(<Page />, { me: reader });
    await screen.findByRole("table");
    expect(screen.queryByRole("region", { name: "New, to review" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Keep|Not a technology|Merge/ })).not.toBeInTheDocument();
  });

  it("Keep leaves the review at once; a refusal brings it back with a toast", async () => {
    server.use(
      reply("get", "/technologies", techList),
      replyError("post", "/technologies/3/review", 400, "already reviewed"),
    );
    const { user } = await renderPage(<Page />);
    await user.click(await screen.findByRole("button", { name: "Keep zsh" }));
    expect(await screen.findByText("already reviewed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep zsh" })).toBeInTheDocument();
  });

  it("Keep confirms with a toast", async () => {
    let kept = false;
    server.use(
      http.get("*/api/technologies", () =>
        HttpResponse.json({
          ...techList,
          technologies: techList.technologies.map((x) => ({ ...x, is_new: x.is_new && !kept })),
        }),
      ),
      http.post("*/api/technologies/3/review", () => {
        kept = true;
        return HttpResponse.json({ reviewed: "zsh" });
      }),
    );
    const { user } = await renderPage(<Page />);
    await user.click(await screen.findByRole("button", { name: "Keep zsh" }));
    await waitFor(() => expect(screen.queryByRole("region", { name: "New, to review" })).not.toBeInTheDocument());
    expect(await screen.findByText("zsh kept.")).toBeInTheDocument();
  });

  it("Not a technology asks first, says what is lost, then removes it", async () => {
    let body: unknown;
    server.use(
      http.get("*/api/technologies", () =>
        HttpResponse.json({
          ...techList,
          technologies: techList.technologies.filter((x) => !body || x.name !== "zsh"),
        }),
      ),
      http.post("*/api/technologies/ignored", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ignored: "zsh", names: ["zsh"], tasks: 1, learnings: 0 });
      }),
    );
    const { user } = await renderPage(<Page />);
    await user.click(await screen.findByRole("button", { name: "zsh is not a technology" }));
    const confirm = screen.getByRole("alertdialog", { name: "“zsh” is not a technology?" });
    expect(confirm).toHaveTextContent("It is removed from 1 task(s) and 0 learning(s)");
    await user.click(within(confirm).getByRole("button", { name: "Not a technology" }));
    await waitFor(() => expect(screen.queryAllByRole("link", { name: "zsh" })).toHaveLength(0));
    expect(body).toEqual({ name: "zsh" });
    expect(await screen.findByText("zsh removed; it will not come back as a technology.")).toBeInTheDocument();
  });

  it("Merge into… asks for the target and sends its id", async () => {
    let body: unknown;
    server.use(
      reply("get", "/technologies", techList),
      http.post("*/api/technologies/3/merge", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ merged: "zsh", into: "Node.js", tasks: 1, learnings: 0 });
      }),
    );
    const { user } = await renderPage(<Page />);
    await user.click(await screen.findByRole("button", { name: "Merge zsh into another technology" }));
    const dialog = screen.getByRole("dialog", { name: "Merge “zsh”" });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Choose a technology");
    await user.click(within(dialog).getByRole("combobox", { name: "Into technology" }));
    await user.click(await screen.findByRole("option", { name: "Node.js" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Merged zsh into Node.js.")).toBeInTheDocument();
    expect(body).toEqual({ into: 2 });
  });

  it("Where from? loads the records on open, with their commits", async () => {
    server.use(reply("get", "/technologies", techList), reply("get", "/technologies/3/sources", origins));
    const { user } = await renderPage(<Page />);
    const row = (await screen.findAllByRole("button", { name: "Where does zsh come from?" }))[0];
    await user.click(row);
    const dialog = screen.getByRole("dialog", { name: "Where “zsh” comes from" });
    expect(await within(dialog).findByRole("heading", { name: "Tasks tagged with it (1)" })).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Speed up the shell prompt" })).toHaveAttribute("href", "/task/5");
    expect(within(dialog).getByRole("link", { name: "alex-rivera/dotfiles@1a2b3c4" })).toBeInTheDocument();
    // following a link closes the dialog
    await user.click(within(dialog).getByRole("link", { name: "Speed up the shell prompt" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("says when there is nothing yet", async () => {
    server.use(reply("get", "/technologies", { technologies: [], kinds: [] }));
    await renderPage(<Page />);
    expect(await screen.findByText("No technologies yet")).toBeInTheDocument();
  });
});
