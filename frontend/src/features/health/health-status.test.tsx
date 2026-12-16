import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "@/test/msw";
import { renderWithQuery } from "@/test/render";
import { HealthStatus } from "./health-status";

describe("HealthStatus", () => {
  it("shows the API status from /api/health", async () => {
    server.use(http.get("*/api/health", () => HttpResponse.json({ status: "ok" })));
    renderWithQuery(<HealthStatus />);
    expect(await screen.findByText("API status: ok")).toBeInTheDocument();
  });

  it("says when the API fails and asks again on click", async () => {
    let calls = 0;
    server.use(
      http.get("*/api/health", () => {
        calls += 1;
        return calls === 1 ? new HttpResponse(null, { status: 503 }) : HttpResponse.json({ status: "ok" });
      }),
    );
    renderWithQuery(<HealthStatus />);
    expect(await screen.findByText("The API does not answer: health check failed (503)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(await screen.findByText("API status: ok")).toBeInTheDocument();
  });
});
