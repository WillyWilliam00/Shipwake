import type { EditResult } from "@shipwake/shared";
import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { reader, task } from "@/test/fixtures";
import { reply, replyError, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { TaskDetail } from "./task-detail";

const edited: EditResult = { id: 1, action: "updated", changed: ["title"], new_technologies: [] };

describe("TaskDetail", () => {
  it("shows the task, its learnings, sources, related tasks and keywords", async () => {
    server.use(reply("get", "/tasks/1", task));
    await renderPage(<TaskDetail id={1} />);
    expect(await screen.findByRole("heading", { level: 1, name: task.title })).toBeInTheDocument();
    for (const name of ["Summary", "Problem", "Solution", "Learnings", "Pull requests and commits", "Related tasks"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }
    expect(screen.getByRole("link", { name: "northwind-shop/storefront#512" })).toHaveAttribute(
      "href",
      "https://github.com/northwind-shop/storefront/pull/512",
    );
    // the same PR also recorded for another ticket
    expect(screen.getByRole("link", { name: "NW-484" })).toHaveAttribute("href", "/task/2");
    expect(screen.getByText("+46 −12")).toBeInTheDocument();
    expect(screen.getByText("Keywords: double discount")).toBeInTheDocument();
    expect(await screen.findByText("once", { selector: "strong" })).toBeInTheDocument();
  });

  it("gives the owner the edit buttons and readers none", async () => {
    server.use(reply("get", "/tasks/1", task));
    const { unmount } = await renderPage(<TaskDetail id={1} />);
    expect(await screen.findByRole("button", { name: "Edit task" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Edit learning “${task.learnings[0].title}”` })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Delete learning “${task.learnings[0].title}”` })).toBeInTheDocument();
    unmount();
    await renderPage(<TaskDetail id={1} />, { me: reader });
    expect(await screen.findByRole("heading", { level: 1, name: task.title })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Edit|Delete/ })).not.toBeInTheDocument();
  });

  it("says not found for a task that does not exist", async () => {
    server.use(replyError("get", "/tasks/99", 404, "no task 99"));
    await renderPage(<TaskDetail id={99} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Not found." })).toBeInTheDocument();
  });

  it("edits the task: validates with the shared schema, then saves lists from comma-separated lines", async () => {
    let body: unknown;
    server.use(
      reply("get", "/tasks/1", task),
      http.patch("*/api/tasks/1", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(edited);
      }),
    );
    const { user } = await renderPage(<TaskDetail id={1} />);
    await user.click(await screen.findByRole("button", { name: "Edit task" }));
    const dialog = screen.getByRole("dialog", { name: "Edit task" });
    const title = within(dialog).getByLabelText("Title");
    await user.clear(title);
    await user.type(title, "x");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("must have at least 3 characters")).toBeInTheDocument();
    expect(title).toHaveAttribute("aria-invalid", "true");
    expect(body).toBeUndefined();

    await user.type(title, "yz");
    const keywords = within(dialog).getByLabelText("Keywords");
    await user.clear(keywords);
    await user.type(keywords, "cart, , login ");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(body).toMatchObject({ title: "xyz", keywords: ["cart", "login"], technologies: ["SFRA"] });
    expect(await screen.findByText("Task saved.")).toBeInTheDocument();
  });

  it("keeps the edit dialog open with the server's message when it refuses", async () => {
    server.use(reply("get", "/tasks/1", task), replyError("patch", "/tasks/1", 400, "zsh is not a technology"));
    const { user } = await renderPage(<TaskDetail id={1} />);
    await user.click(await screen.findByRole("button", { name: "Edit task" }));
    const dialog = screen.getByRole("dialog", { name: "Edit task" });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("zsh is not a technology")).toBeInTheDocument();
  });
});
