import { join } from "node:path";
import { activitySchema, type Activity, type Area } from "@shipwake/shared";
import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../db/client.ts";
import { collectRuns, sources } from "../db/schema.ts";
import type { Gh } from "../github/gh.ts";
import { activity } from "../services/activity.ts";
import { collect, skip } from "../services/collect.ts";
import { editLearning } from "../services/edit.ts";
import { add } from "../services/entries.ts";
import { defaultConfig, saveConfig } from "../system/config.ts";
import { entry, tempDir, whois } from "../test-helpers.ts";
import { createApp } from "./app.ts";
import { AppState } from "./state.ts";
import { from } from "./test-state.ts";

const opened: Db[] = [];
afterEach(() => {
  for (const db of opened.splice(0)) closeDb(db);
});

/** A file database, the server's state on it, and a second connection standing for the CLI (another process). */
function setup({ others = "read" }: { others?: "read" | "none" } = {}) {
  const dir = tempDir("shipwake-activity-");
  const dbFile = join(dir, "shipwake.db");
  const cfgFile = join(dir, "config.toml");
  saveConfig({ ...defaultConfig(), owner_login: "owner@example.com", github_user: "jdoe", others }, cfgFile);
  const db = openDb(dbFile);
  const cli = openDb(dbFile);
  opened.push(db, cli);
  const state = new AppState({ db, dbFile, cfgFile, network: "tailscale", whois });
  return { state, cli, app: createApp(state) };
}

/** gh fake: one repository with one merged PR; `during` runs while the collection is under way. */
const fakeGh =
  (during: () => void = () => {}): Gh =>
  (args) => {
    const cmd = args.join(" ");
    if (cmd.startsWith("api -X GET search/issues")) {
      return { total_count: 1, items: [{ repository_url: "https://api.github.com/repos/acme/shop" }] };
    }
    if (cmd.startsWith("api -X GET search/commits")) return { total_count: 0, items: [] };
    if (cmd.startsWith("pr list")) {
      during();
      return [{ number: 7, title: "Add cart", mergedAt: "2026-11-09T00:00:00Z" }];
    }
    if (cmd.includes("/branches")) return [];
    throw new Error(`unexpected gh call: ${cmd}`);
  };

const moved = (before: Activity, after: Activity) =>
  (Object.keys(after.counters) as Area[]).filter((a) => after.counters[a] !== before.counters[a]);

describe("GET /api/activity", () => {
  it("is idle on a new database", async () => {
    const { app } = setup();
    const a = activitySchema.parse(await (await app.request("/api/activity")).json());
    expect(a).toEqual({
      active: false,
      queue: { pending: 0, awaiting_approval: 0, done: 0, skipped: 0, last_recorded: null, eta_seconds: null },
      collect: null,
      counters: { tasks: 0, techs: 0, learnings: 0, repos: 0, queue: 0, collect: 0 },
    });
  });

  it("is active while a collection runs and right after a recording, idle after the window", () => {
    const { state, cli } = setup();
    let during: Activity | undefined;
    collect(
      fakeGh(() => (during = activity(state.db))),
      cli,
      { ...defaultConfig(), github_user: "jdoe" },
      new Date("2026-01-01"),
    );
    expect(during).toMatchObject({
      active: true,
      collect: { status: "running", current: "acme/shop", repos_total: 1 },
    });
    const after = activity(state.db);
    expect(after).toMatchObject({
      active: false,
      collect: { status: "finished", repos_done: 1, prs: 1, current: null },
    });

    const r = add(cli, entry());
    const now = Date.now();
    expect(activity(state.db, now)).toMatchObject({
      active: true,
      queue: { last_recorded: { task_id: r.task_id, title: "Fix the cart total" } },
    });
    expect(activity(state.db, now + 61_000).active).toBe(false);
  });

  it("does not stay active for a collection that crashed (running, but no progress for 2 minutes)", () => {
    const { state, cli } = setup();
    let during: Activity | undefined;
    const crash = () => {
      during = activity(state.db);
      throw new Error("killed");
    };
    // a killed process leaves its row running: simulate it by failing in the middle, then restoring the row
    expect(() =>
      collect(fakeGh(crash), cli, { ...defaultConfig(), github_user: "jdoe" }, new Date("2026-01-01")),
    ).not.toThrow();
    cli.update(collectRuns).set({ status: "running", finishedAt: null, current: "acme/shop" }).run();
    const updated = Date.parse(during!.collect!.updated_at);
    expect(activity(state.db, updated + 60_000)).toMatchObject({ active: true, collect: { status: "running" } });
    expect(activity(state.db, updated + 121_000)).toMatchObject({ active: false, collect: { status: "running" } });
    // the next collection marks it interrupted
    collect(fakeGh(), cli, { ...defaultConfig(), github_user: "jdoe" }, new Date("2026-01-01"));
    const runs = cli.select({ status: collectRuns.status, error: collectRuns.error }).from(collectRuns).all();
    expect(runs).toEqual([
      { status: "failed", error: "interrupted" },
      { status: "finished", error: null },
    ]);
  });

  it("moves the counters of the areas another process wrote to", () => {
    const { state, cli } = setup();
    let before = activity(state.db);
    const r = add(cli, entry());
    let now = activity(state.db);
    expect(moved(before, now)).toEqual(["tasks", "techs", "learnings", "repos", "queue"]);
    before = now;
    editLearning(cli, r.learnings[0], { title: "Shipping promotions run after tax" });
    now = activity(state.db);
    expect(moved(before, now)).toEqual(["learnings"]);
    before = now;
    cli.insert(sources).values({ repo: "acme/shop", kind: "pr", ref: "8" }).run();
    const id = cli.select({ id: sources.id }).from(sources).where(eq(sources.ref, "8")).get()!.id;
    skip(cli, [id]);
    now = activity(state.db);
    expect(moved(before, now)).toEqual(["queue"]);
    before = now;
    collect(fakeGh(), cli, { ...defaultConfig(), github_user: "jdoe" }, new Date("2026-01-01"));
    expect(moved(before, activity(state.db))).toEqual(["queue", "collect"]);
  });

  it("has the roles of the other read endpoints", async () => {
    const { app } = setup();
    expect((await app.request("/api/activity", {}, from("100.64.0.2"))).status).toBe(200);
    expect((await app.request("/api/activity", {}, from("100.64.9.9"))).status).toBe(403);
    const closed = setup({ others: "none" });
    expect((await closed.app.request("/api/activity", {}, from("100.64.0.2"))).status).toBe(403);
    expect((await closed.app.request("/api/activity", {}, from("100.64.0.1"))).status).toBe(200);
  });

  it("estimates the time left from the pace of the latest recordings", () => {
    const { state } = setup();
    for (const [i, ref] of ["1", "2", "3"].entries()) {
      add(
        state.db,
        entry({ ticket: `SHOP-${i + 1}` }, { sources: [{ repo: "acme/shop", kind: "pr", ref }], learnings: [] }),
      );
    }
    state.db
      .insert(sources)
      .values([
        { repo: "acme/shop", kind: "pr", ref: "8" },
        { repo: "acme/shop", kind: "pr", ref: "9" },
      ])
      .run();
    const now = Date.parse("2026-12-16T12:00:00Z");
    // recorded 60 s apart: two pending sources need about two minutes
    for (const [ref, at] of [
      ["1", "11:57:00"],
      ["2", "11:58:00"],
      ["3", "11:59:00"],
    ]) {
      state.db
        .update(sources)
        .set({ recordedAt: `2026-12-16T${at}Z` })
        .where(eq(sources.ref, ref))
        .run();
    }
    expect(activity(state.db, now)).toMatchObject({ active: false, queue: { pending: 2, eta_seconds: 120 } });
    expect(activity(state.db, now - 30_000).active).toBe(true);
    expect(activity(state.db, now + 3 * 3600_000).queue.eta_seconds).toBeNull();
  });
});
