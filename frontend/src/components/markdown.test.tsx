import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Markdown } from "./markdown";

describe("Markdown", () => {
  it("renders markdown and highlights code with a language loaded on demand", async () => {
    const { container } = render(<Markdown>{"Use **retries**.\n\n```ts\nconst retries = 3;\n```"}</Markdown>);
    expect(await screen.findByText("retries", { selector: "strong" })).toBeInTheDocument();
    await expect.poll(() => container.querySelector("pre.shiki span[style]")).not.toBeNull();
  });

  it("does not render raw HTML", async () => {
    const { container } = render(<Markdown>{'Hello <img src="x" onerror="alert(1)"> **world**'}</Markdown>);
    expect(await screen.findByText("world", { selector: "strong" })).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });
});
