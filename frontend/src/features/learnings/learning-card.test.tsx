import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { TaskDetail } from "@/features/tasks/task-detail";
import { learning, task } from "@/test/fixtures";
import { reply, server } from "@/test/msw";
import { renderPage } from "@/test/render";

const deleteButton = `Delete learning “${learning.title}”`;

describe("learning edit and delete (owner)", () => {
  it("asks before deleting, removes the learning at once and confirms with a toast", async () => {
    let release!: () => void;
    server.use(
      reply("get", "/tasks/1", task),
      http.delete("*/api/learnings/7", async () => {
        await new Promise<void>((r) => (release = r));
        return HttpResponse.json({ deleted: 7, title: learning.title, task_id: 1 });
      }),
    );
    const { user } = await renderPage(<TaskDetail id={1} />);
    await user.click(await screen.findByRole("button", { name: deleteButton }));
    const confirm = screen.getByRole("alertdialog", { name: "Delete this learning?" });
    expect(confirm).toHaveTextContent(`“${learning.title}” will be removed`);
    // Cancel has the focus: Enter never deletes by accident
    expect(within(confirm).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await user.click(within(confirm).getByRole("button", { name: "Delete" }));
    // gone before the server answers
    await waitFor(() => expect(screen.queryByRole("heading", { name: learning.title })).not.toBeInTheDocument());
    release();
    expect(await screen.findByText(`Deleted “${learning.title}”.`)).toBeInTheDocument();
  });

  it("puts the learning back and says why when the server refuses", async () => {
    server.use(
      reply("get", "/tasks/1", task),
      http.delete("*/api/learnings/7", () =>
        HttpResponse.json({ error: { code: "forbidden", message: "only the owner can do this" } }, { status: 403 }),
      ),
    );
    const { user } = await renderPage(<TaskDetail id={1} />);
    await user.click(await screen.findByRole("button", { name: deleteButton }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("only the owner can do this")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: learning.title })).toBeInTheDocument();
  });

  it("edits a learning with its keywords and technologies", async () => {
    let body: unknown;
    server.use(
      reply("get", "/tasks/1", task),
      http.patch("*/api/learnings/7", async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ id: 7, action: "updated", changed: ["body"], new_technologies: [] });
      }),
    );
    const { user } = await renderPage(<TaskDetail id={1} />);
    await user.click(await screen.findByRole("button", { name: `Edit learning “${learning.title}”` }));
    const dialog = screen.getByRole("dialog", { name: "Edit learning" });
    const techs = within(dialog).getByLabelText("Technologies");
    await user.clear(techs);
    await user.type(techs, "SFRA, Node.js");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Learning saved.")).toBeInTheDocument();
    expect(body).toMatchObject({
      title: learning.title,
      technologies: ["SFRA", "Node.js"],
      keywords: ["basket merge"],
    });
  });
});
