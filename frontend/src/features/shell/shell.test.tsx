import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { owner, reader } from "@/test/fixtures";
import { reply, server } from "@/test/msw";
import { renderPage } from "@/test/render";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

const noUpdate = { current: "0.4.0", latest: null, available: false, changes: [] };

describe("SiteHeader", () => {
  it("shows Settings to the owner only", async () => {
    const { unmount } = await renderPage(<SiteHeader />);
    const nav = await screen.findByRole("navigation", { name: "Primary" });
    expect(nav).toHaveTextContent("RecentSearchTechnologiesProfileSettings");
    unmount();
    await renderPage(<SiteHeader />, { me: reader });
    expect(await screen.findByRole("navigation", { name: "Primary" })).not.toHaveTextContent("Settings");
  });

  it("marks the current page", async () => {
    await renderPage(<SiteHeader />, { path: "/search" });
    expect(await screen.findByRole("link", { name: "Search" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Recent" })).not.toHaveAttribute("aria-current");
  });
});

describe("SiteFooter", () => {
  it("shows the version, the channel and the role", async () => {
    server.use(reply("get", "/update", noUpdate));
    await renderPage(<SiteFooter />, { me: reader });
    expect(await screen.findByText("Shipwake 0.4.0 (release) · read-only")).toBeInTheDocument();
  });

  it("tells the owner when a newer release exists", async () => {
    server.use(reply("get", "/update", { ...noUpdate, latest: "0.5.0", available: true, reason: "newer-release" }));
    await renderPage(<SiteFooter />, { me: owner });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Shipwake 0.5.0 is available (you have 0.4.0). Run shipwake update on the server.",
    );
  });

  it("says demo data in demo mode and does not check for updates", async () => {
    await renderPage(<SiteFooter />, { me: { ...owner, demo: true } });
    expect(await screen.findByText("Shipwake 0.4.0 (release) · demo data")).toBeInTheDocument();
  });
});
