import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Heatmap } from "./heatmap";

/** Two weeks of March 2026 (Mon 2 to Sun 15) with work on the 3rd and the 10th. */
function show(selected?: string) {
  const onSelect = vi.fn();
  render(
    <Heatmap
      label="Activity per day"
      from="2026-03-04"
      to="2026-03-15"
      by="tasks"
      max={4}
      days={[
        { date: "2026-03-04", count: 1 },
        { date: "2026-03-10", count: 4 },
      ]}
      selected={selected}
      onSelect={onSelect}
    />,
  );
  return { onSelect, grid: screen.getByRole("grid", { name: "Activity per day" }), user: userEvent.setup() };
}

describe("Heatmap", () => {
  it("has one labelled cell per day of the period, by weekday rows", () => {
    const { grid } = show();
    const cells = within(grid).getAllByRole("button");
    expect(cells).toHaveLength(12);
    expect(within(grid).getAllByRole("row")).toHaveLength(7); // Monday to Sunday (month labels are visual only)
    expect(within(grid).getByRole("rowheader", { name: "Mon" })).toBeInTheDocument();
    expect(within(grid).getByRole("button", { name: "Tuesday, March 10, 2026: 4 tasks" })).toHaveClass("bg-heat-4");
    expect(within(grid).getByRole("button", { name: "Wednesday, March 4, 2026: 1 task" })).toHaveClass("bg-heat-1");
    expect(within(grid).getByRole("button", { name: "Thursday, March 5, 2026: 0 tasks" })).toHaveClass("bg-muted");
  });

  it("is one tab stop, moved with the arrow keys, Home and End", async () => {
    const { user, onSelect } = show("2026-03-10");
    await user.tab();
    const day = (name: RegExp) => screen.getByRole("button", { name });
    expect(day(/March 10/)).toHaveFocus();
    expect(day(/March 10/).closest("td")).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowUp}");
    expect(day(/March 9,/)).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    // March 2 is before the period: focus stays
    expect(day(/March 9,/)).toHaveFocus();
    await user.keyboard("{ArrowRight}{ArrowDown}");
    expect(day(/March 10/)).toHaveFocus();
    await user.keyboard("{Home}");
    expect(day(/March 4,/)).toHaveFocus();
    await user.keyboard("{End}");
    expect(day(/March 15/)).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith("2026-03-15");
    expect(screen.getAllByRole("button").filter((b) => b.tabIndex === 0)).toHaveLength(1);
  });
});
