import { apiErrorSchema, dayWorkSchema, heatmapSchema, profileSchema, techProfileSchema } from "@shipwake/shared";
import { testClient } from "hono/testing";
import { describe, expect, it } from "vitest";
import { add } from "../services/entries.ts";
import { lookup } from "../services/techs.ts";
import { entry, whois } from "../test-helpers.ts";
import { createApp } from "./app.ts";
import { from, testState } from "./test-state.ts";

/** A reader's client (a friend's phone on the tailnet) over one recorded task, merged on 2026-11-02. */
function setup() {
  const state = testState({ network: "tailscale", whois });
  add(state.db, entry());
  const app = createApp(state);
  return { state, app, reader: testClient(app, from("100.64.0.2")) };
}

describe("profile routes", () => {
  it("answer readers with the shared shapes", async () => {
    const { state, reader } = setup();
    const res = await reader.api.profile.$get({ query: { from: "2026-11-01", to: "2026-11-30" } });
    expect(res.status).toBe(200);
    const p = profileSchema.parse(await res.json());
    expect(p.totals).toMatchObject({ tasks: 1, prs: 1, repos: 1, active_days: 1 });
    expect(p.period.previous).toEqual({ from: "2026-10-02", to: "2026-10-31" });

    const sfcc = lookup(state.db, "Salesforce Commerce Cloud");
    if (!sfcc) throw new Error("SFCC is missing");
    const usage = await reader.api.technologies[":id"].usage.$get({
      param: { id: String(sfcc.id) },
      query: { from: "2026-01-01", to: "2026-12-31" },
    });
    expect(usage.status).toBe(200);
    const t = techProfileSchema.parse(await usage.json());
    expect(t).toMatchObject({ name: "Salesforce Commerce Cloud", first_used: "2026-11-02", tasks: 1, learnings: 1 });
    expect(t.months).toHaveLength(12);
  });

  it("refuse invalid periods and unknown technologies", async () => {
    const { reader } = setup();
    for (const query of [{ from: "2026-13-01" }, { from: "2026-11-30", to: "2026-11-01" }, { to: "yesterday" }]) {
      const res = await reader.api.profile.$get({ query });
      expect(res.status).toBe(400);
      expect(apiErrorSchema.parse(await res.json()).error.code).toBe("invalid");
    }
    const res = await reader.api.technologies[":id"].usage.$get({ param: { id: "999" }, query: {} });
    expect(res.status).toBe(404);
  });

  it("answer the heatmap and a day's work", async () => {
    const { reader } = setup();
    const res = await reader.api.activity.heatmap.$get({
      query: { from: "2026-11-01", to: "2026-11-30", by: "sources" },
    });
    expect(res.status).toBe(200);
    expect(heatmapSchema.parse(await res.json()).days).toEqual([{ date: "2026-11-02", count: 1 }]);
    const day = await reader.api.activity.days[":date"].$get({ param: { date: "2026-11-02" }, query: {} });
    expect(dayWorkSchema.parse(await day.json()).tasks.map((t) => t.ticket)).toEqual(["SHOP-1"]);
    for (const bad of [
      reader.api.activity.heatmap.$get({ query: { by: "lines" as "tasks" } }),
      reader.api.activity.heatmap.$get({ query: { tech: "x" } }),
      reader.api.activity.days[":date"].$get({ param: { date: "2026-02-30" }, query: {} }),
    ]) {
      expect((await bad).status).toBe(400);
    }
  });
});
