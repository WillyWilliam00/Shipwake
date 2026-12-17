import { join } from "node:path";
import type { Entry } from "@shipwake/shared";
import { describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../db/client.ts";
import { entry, memoryDb, tempDir } from "../test-helpers.ts";
import { buildDemo } from "./demo.ts";
import { add } from "./entries.ts";
import { addDays, isoDay, monthsBetween, profile, resolvePeriod, techProfile } from "./profile.ts";
import { lookup } from "./techs.ts";

const today = new Date("2026-06-30T12:00:00Z");

type Source = Entry["sources"][number];
const pr = (repo: string, ref: string, merged_at: string): Source => ({ repo, kind: "pr", ref, merged_at });
const commit = (repo: string, ref: string, merged_at: string): Source => ({ repo, kind: "commit", ref, merged_at });

/** Invented work: acme/shop and acme/api over two quarters of 2026. */
function seeded(): Db {
  const db = memoryDb();
  const task = (ticket: string, repo: string, sources: Source[], techs: string[], learnings: Entry["learnings"] = []) =>
    add(
      db,
      entry(
        { ticket, repo, title: `Work on ${ticket}` },
        { sources, technologies: techs.map((name) => ({ name, kind: "tool" })), learnings },
      ),
    );
  // previous quarter (Jan to Mar)
  task("SHOP-1", "acme/shop", [pr("acme/shop", "1", "2026-01-10T09:00:00Z")], ["Vue.js", "Webpack"]);
  task("SHOP-2", "acme/shop", [pr("acme/shop", "2", "2026-02-11T09:00:00Z")], ["Vue.js", "Webpack"]);
  task("API-1", "acme/api", [pr("acme/api", "1", "2026-03-12T09:00:00Z")], ["Go"]);
  // this quarter (Apr to Jun): a task spanning two days, a PR closing two tickets, a commit
  task(
    "SHOP-3",
    "acme/shop",
    [pr("acme/shop", "3", "2026-04-01T09:00:00Z"), commit("acme/shop", "a".repeat(40), "2026-04-02T23:30:00Z")],
    ["Vue.js", "Vitest"],
    [
      {
        title: "Vitest runs ESM natively",
        body: "No transform is needed for ESM packages in Vitest, unlike Jest.",
        technologies: ["Vitest"],
      },
    ],
  );
  task("SHOP-4", "acme/shop", [pr("acme/shop", "4", "2026-05-20T10:00:00Z")], ["Vitest", "Go"]);
  task("SHOP-5", "acme/shop", [pr("acme/shop", "4", "2026-05-20T10:00:00Z")], ["Vue.js"]);
  task("API-2", "acme/api", [pr("acme/api", "2", "2026-06-30T22:00:00Z")], ["Go"]);
  return db;
}

describe("periods", () => {
  it("resolves the previous period of the same length, none for all time", () => {
    expect(resolvePeriod({ from: "2026-04-01", to: "2026-06-30" }, today)).toEqual({
      from: "2026-04-01",
      to: "2026-06-30",
      previous: { from: "2025-12-31", to: "2026-03-31" }, // 91 days, like April to June
    });
    expect(resolvePeriod({ from: "2026-06-01" }, today).previous).toEqual({ from: "2026-05-02", to: "2026-05-31" });
    expect(resolvePeriod({}, today)).toEqual({ from: null, to: "2026-06-30", previous: null });
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(isoDay(today)).toBe("2026-06-30");
    expect(monthsBetween("2025-11-15", "2026-02-01")).toEqual(["2025-11", "2025-12", "2026-01", "2026-02"]);
  });
});

describe("profile", () => {
  it("counts the work of the period, by the dates of its PRs and commits", () => {
    const p = profile(seeded(), { from: "2026-04-01", to: "2026-06-30" }, today);
    // the PR closing SHOP-4 and SHOP-5 is one PR, two tasks; 23:30 UTC stays on the 2nd
    expect(p.totals).toEqual({ tasks: 4, prs: 3, commits: 1, repos: 2, learnings: 1, active_days: 4 });
    expect(p.previous_totals).toEqual({ tasks: 3, prs: 3, commits: 0, repos: 2, learnings: 0, active_days: 3 });
    expect(p.repos).toEqual([
      { repo: "acme/shop", tasks: 3 },
      { repo: "acme/api", tasks: 1 },
    ]);
  });

  it("gives each technology its usage, first and last use and trend", () => {
    const p = profile(seeded(), { from: "2026-04-01", to: "2026-06-30" }, today);
    const byName = Object.fromEntries(p.technologies.map((t) => [t.name, t]));
    expect(byName["Vue.js"]).toMatchObject({ tasks: 2, previous_tasks: 2, trend: "steady", first_used: "2026-01-10" });
    expect(byName.Go).toMatchObject({ tasks: 2, previous_tasks: 1, trend: "growing", last_used: "2026-06-30" });
    expect(byName.Vitest).toMatchObject({ tasks: 2, learnings: 1, trend: "new", first_used: "2026-04-01" });
    // not used any more: still listed, so that the profile shows what faded
    expect(byName.Webpack).toMatchObject({ tasks: 0, previous_tasks: 2, trend: "fading", last_used: "2026-02-11" });
    expect(p.technologies[0].tasks).toBeGreaterThanOrEqual(p.technologies.at(-1)?.tasks ?? 0);
  });

  it("covers all time without trends, and is empty on an empty database", () => {
    const all = profile(seeded(), {}, today);
    expect(all.period.previous).toBeNull();
    expect(all.previous_totals).toBeNull();
    expect(all.totals.tasks).toBe(7);
    expect(all.technologies.every((t) => t.trend === null && t.previous_tasks === null)).toBe(true);
    const empty = profile(memoryDb(), { from: "2026-01-01" }, today);
    expect(empty.totals).toEqual({ tasks: 0, prs: 0, commits: 0, repos: 0, learnings: 0, active_days: 0 });
    expect(empty.technologies).toEqual([]);
  });
});

describe("technology profile", () => {
  it("gives tasks per month, every month present, and the technologies used with it", () => {
    const db = seeded();
    const vue = lookup(db, "vuejs");
    if (!vue) throw new Error("Vue is missing");
    const t = techProfile(db, vue.id, { from: "2026-01-01", to: "2026-06-30" }, today);
    expect(t).toMatchObject({ name: "Vue.js", tasks: 4, first_used: "2026-01-10", last_used: "2026-05-20" });
    expect(t.months).toEqual([
      { month: "2026-01", tasks: 1 },
      { month: "2026-02", tasks: 1 },
      { month: "2026-03", tasks: 0 },
      { month: "2026-04", tasks: 1 },
      { month: "2026-05", tasks: 1 },
      { month: "2026-06", tasks: 0 },
    ]);
    expect(t.related.map((r) => [r.name, r.tasks])).toEqual([
      ["Webpack", 2],
      ["Vitest", 1],
    ]);
  });

  it("starts all time at the first use, and fails on an unknown technology", () => {
    const db = seeded();
    const go = lookup(db, "Go");
    if (!go) throw new Error("Go is missing");
    const t = techProfile(db, go.id, {}, today);
    expect(t.months[0]).toEqual({ month: "2026-03", tasks: 1 });
    expect(t.months.at(-1)).toEqual({ month: "2026-06", tasks: 1 });
    expect(() => techProfile(db, 9999, {}, today)).toThrow(/not found/);
  });
});

describe("on the demo data", () => {
  it("looks like a year of work: every month active, technologies growing and fading", () => {
    const path = join(tempDir(), "demo.db");
    buildDemo(path);
    const db = openDb(path);
    try {
      const now = new Date();
      const year = profile(db, { from: addDays(isoDay(now), -364) }, now);
      expect(year.totals.tasks).toBeGreaterThanOrEqual(50);
      expect(year.totals.active_days).toBeGreaterThanOrEqual(60);
      expect(year.repos.length).toBeGreaterThanOrEqual(5);
      const quarter = profile(db, { from: addDays(isoDay(now), -89) }, now);
      const trends = new Set(quarter.technologies.map((t) => t.trend));
      for (const t of ["growing", "fading", "new"] as const) expect(trends).toContain(t);
      const ts = year.technologies.find((t) => t.name === "TypeScript");
      if (!ts) throw new Error("TypeScript is missing");
      const usage = techProfile(db, ts.id, { from: addDays(isoDay(now), -364) }, now);
      expect(usage.months).toHaveLength(13);
      expect(usage.related[0]?.name).toBe("Node.js");
    } finally {
      closeDb(db);
    }
  });
});
