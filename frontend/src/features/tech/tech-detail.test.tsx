import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { reader, techDetail, techUsage } from "@/test/fixtures";
import { reply, replyError, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { TechDetail } from "./tech-detail";

describe("TechDetail", () => {
  it("shows the technology's learnings and tasks, with years to filter by", async () => {
    server.use(reply("get", "/technologies/1", techDetail), reply("get", "/technologies/1/usage", techUsage));
    await renderPage(<TechDetail id={1} />);
    expect(await screen.findByRole("heading", { level: 1, name: "SFRA" })).toBeInTheDocument();
    expect(screen.getByText(/Part of Salesforce Commerce Cloud/)).toBeInTheDocument();
    const years = screen.getByRole("navigation", { name: "Year" });
    expect(years).toHaveTextContent("All years20252026");
    expect(screen.getByRole("link", { name: "2025" })).toHaveAttribute("href", "/tech/1?year=2025");
    expect(screen.getByRole("heading", { level: 3, name: techDetail.learnings[0].title })).toBeInTheDocument();
    // the task, and the learning's link to the task it came from
    for (const link of screen.getAllByRole("link", { name: techDetail.tasks[0].title })) {
      expect(link).toHaveAttribute("href", "/task/1");
    }
    expect(screen.getByRole("button", { name: "SFRA is not a technology" })).toBeInTheDocument();
  });

  it("shows readers no write action", async () => {
    server.use(reply("get", "/technologies/1", techDetail), reply("get", "/technologies/1/usage", techUsage));
    await renderPage(<TechDetail id={1} />, { me: reader });
    expect(await screen.findByRole("heading", { level: 1, name: "SFRA" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Where does SFRA come from?" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /not a technology|Keep|Edit|Delete/ })).not.toBeInTheDocument();
  });

  it("says not found for an unknown technology", async () => {
    server.use(replyError("get", "/technologies/42", 404, "no technology 42"));
    await renderPage(<TechDetail id={42} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Not found." })).toBeInTheDocument();
  });
});
