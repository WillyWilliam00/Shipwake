import type { Entry } from "@shipwake/shared";
import { describe, expect, it } from "vitest";
import { entry, memoryDb } from "../test-helpers.ts";
import { add } from "./entries.ts";
import { dayWork, heatmap } from "./heatmap.ts";
import { lookup } from "./techs.ts";

const today = new Date("2026-03-31T12:00:00Z");

/** Invented work in March 2026: two repositories, a PR closing two tickets, a task with commits on two days. */
function seeded() {
  const db = memoryDb();
  const task = (ticket: string, repo: string, sources: Entry["sources"], tech: string) =>
    add(
      db,
      entry({ ticket, repo, title: `Work on ${ticket}` }, { sources, technologies: [{ name: tech }], learnings: [] }),
    );
  task(
    "SHOP-1",
    "acme/shop",
    [
      { repo: "acme/shop", kind: "commit", ref: "a".repeat(40), merged_at: "2026-03-02T09:00:00Z", title: "Start" },
      { repo: "acme/shop", kind: "commit", ref: "b".repeat(40), merged_at: "2026-03-02T17:00:00Z", title: "Finish" },
      { repo: "acme/shop", kind: "pr", ref: "7", merged_at: "2026-03-03T10:00:00Z", title: "Cart totals" },
    ],
    "Vitest",
  );
  const shared = { repo: "acme/shop", kind: "pr", ref: "8", merged_at: "2026-03-03T11:00:00Z" } as const;
  task("SHOP-2", "acme/shop", [shared], "Go");
  task("SHOP-3", "acme/shop", [shared], "Go");
  task("API-1", "acme/api", [{ repo: "acme/api", kind: "pr", ref: "1", merged_at: "2026-01-15T08:00:00Z" }], "Go");
  return db;
}

describe("heatmap", () => {
  it("counts tasks or PRs and commits per day", () => {
    const db = seeded();
    const tasks = heatmap(db, { from: "2026-03-01", to: "2026-03-31", by: "tasks" }, today);
    expect(tasks).toEqual({
      from: "2026-03-01",
      to: "2026-03-31",
      by: "tasks",
      days: [
        { date: "2026-03-02", count: 1 },
        { date: "2026-03-03", count: 3 },
      ],
      total: 3,
      max: 3,
    });
    const sources = heatmap(db, { from: "2026-03-01", to: "2026-03-31", by: "sources" }, today);
    expect(sources.days).toEqual([
      { date: "2026-03-02", count: 2 },
      { date: "2026-03-03", count: 2 }, // PR 8 closes two tickets but is one PR
    ]);
    expect(sources.total).toBe(4);
  });

  it("filters by repository and technology, and starts all time at the first work", () => {
    const db = seeded();
    const go = lookup(db, "Go");
    if (!go) throw new Error("Go is missing");
    const all = heatmap(db, { by: "tasks", tech: go.id }, today);
    expect(all.from).toBe("2026-01-15");
    expect(all.days).toEqual([
      { date: "2026-01-15", count: 1 },
      { date: "2026-03-03", count: 2 },
    ]);
    // the grid stays the same when a filter leaves the first day out
    const shop = heatmap(db, { by: "tasks", repo: "acme/shop" }, today);
    expect(shop).toMatchObject({ from: "2026-01-15", total: 3 });
    expect(heatmap(memoryDb(), { by: "tasks" }, today)).toEqual({
      from: "2026-03-31",
      to: "2026-03-31",
      by: "tasks",
      days: [],
      total: 0,
      max: 0,
    });
  });
});

describe("a day's work", () => {
  it("lists the tasks of the day with that day's PRs and commits, in order", () => {
    const db = seeded();
    const day = dayWork(db, "2026-03-03");
    expect(day.tasks.map((t) => [t.ticket, t.sources.map((s) => s.label)])).toEqual([
      ["SHOP-1", ["acme/shop#7"]],
      ["SHOP-2", ["acme/shop#8"]],
      ["SHOP-3", ["acme/shop#8"]],
    ]);
    expect(day.tasks[0].sources[0]).toMatchObject({
      kind: "pr",
      url: "https://github.com/acme/shop/pull/7",
      title: "Cart totals",
      merged_at: "2026-03-03T10:00:00Z",
    });
    expect(dayWork(db, "2026-03-02").tasks[0].sources.map((s) => s.label)).toEqual([
      "acme/shop@aaaaaaa",
      "acme/shop@bbbbbbb",
    ]);
    const vitest = lookup(db, "Vitest");
    expect(dayWork(db, "2026-03-03", { tech: vitest?.id }).tasks).toHaveLength(1);
    expect(dayWork(db, "2026-03-03", { repo: "acme/api" }).tasks).toEqual([]);
  });
});
