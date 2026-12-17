import { entryJsonSchema } from "@shipwake/shared";
import { readFileSync } from "node:fs";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { learnings, sources, taskSources, tasks, taskTech, technologies } from "../db/schema.ts";
import { ENTRY_SCHEMA } from "../system/paths.ts";
import { entry, memoryDb, rows } from "../test-helpers.ts";
import { add, taskKey, validate } from "./entries.ts";
import { type ShipwakeError } from "./errors.ts";
import { search } from "./search.ts";
import { merge } from "./techs.ts";

const techsOf = (db: ReturnType<typeof memoryDb>, taskId: number) =>
  db
    .select({ name: technologies.name })
    .from(taskTech)
    .innerJoin(technologies, eq(technologies.id, taskTech.techId))
    .where(eq(taskTech.taskId, taskId))
    .orderBy(technologies.name)
    .all()
    .map((r) => r.name);

describe("shipwake add", () => {
  it("is idempotent: adding the same entry twice changes nothing", () => {
    const db = memoryDb();
    const first = add(db, entry());
    const snapshot = db.select().from(tasks).all();
    const counts = [tasks, sources, learnings, technologies, taskTech].map((t) => rows(db, t));
    const second = add(db, entry());
    expect(first.action).toBe("created");
    expect(second).toMatchObject({ action: "unchanged", task_id: first.task_id });
    expect([tasks, sources, learnings, technologies, taskTech].map((t) => rows(db, t))).toEqual(counts);
    expect(db.select().from(tasks).all()).toEqual(snapshot);
  });

  it("keeps one task per ticket: a second PR for the same ticket joins the task", () => {
    const db = memoryDb();
    const a = add(db, entry());
    const b = add(
      db,
      entry(
        { ticket: "shop-1", title: "Fix the cart total and the mini cart" },
        { sources: [{ repo: "acme/shop", kind: "pr", ref: "12", merged_at: "2026-11-05T09:00:00Z" }] },
      ),
    );
    expect(b).toMatchObject({ task_id: a.task_id, action: "updated" });
    const task = db.select().from(tasks).where(eq(tasks.id, a.task_id)).get()!;
    expect(task).toMatchObject({
      title: "Fix the cart total and the mini cart",
      firstAt: "2026-11-02T10:00:00Z",
      lastAt: "2026-11-05T09:00:00Z",
    });
    expect(rows(db, taskSources, eq(taskSources.taskId, a.task_id))).toBe(2);
  });

  it("derives a stable key from the earliest source when there is no ticket", () => {
    const e = entry(
      { ticket: null },
      {
        sources: [
          { repo: "acme/shop", kind: "commit", ref: "bbbbbbbbbbbbbbbbbbbb", merged_at: "2026-11-03T00:00:00Z" },
          { repo: "acme/shop", kind: "pr", ref: "#7", merged_at: "2026-11-01T00:00:00Z" },
        ],
      },
    );
    expect(taskKey(e)).toBe("~pr:acme/shop#7");
    expect(taskKey({ ...e, sources: [...e.sources].reverse() })).toBe("~pr:acme/shop#7");
    const db = memoryDb();
    expect(add(db, e).task_id).toBe(add(db, e).task_id);
  });

  it("creates every technology as new the first time, then matches any spelling and the owner's merges", () => {
    const db = memoryDb();
    const r = add(db, entry());
    expect(techsOf(db, r.task_id)).toEqual(["Node.js", "Salesforce Commerce Cloud"]);
    expect(r.new_technologies.sort()).toEqual(["Node.js", "Salesforce Commerce Cloud"]);
    const second = (ref: string, name: string) =>
      add(
        db,
        entry(
          { ticket: `SHOP-${ref}` },
          { sources: [{ repo: "acme/shop", kind: "pr", ref }], technologies: [{ name }], learnings: [] },
        ),
      );
    expect(second("98", "node-JS").new_technologies).toEqual([]);
    expect(second("99", "SFCC").new_technologies).toEqual(["SFCC"]);
    merge(db, "SFCC", "Salesforce Commerce Cloud");
    const r3 = second("100", "sfcc");
    expect(r3.new_technologies).toEqual([]);
    expect(techsOf(db, r3.task_id)).toEqual(["Salesforce Commerce Cloud"]);
  });

  it("marks queued sources as done", () => {
    const db = memoryDb();
    db.insert(sources).values({ repo: "acme/shop", kind: "pr", ref: "10" }).run();
    add(db, entry());
    expect(db.select({ state: sources.state }).from(sources).get()?.state).toBe("done");
  });

  it("rejects an invalid entry with every error and writes nothing", () => {
    const db = memoryDb();
    const bad = JSON.parse(JSON.stringify(entry())) as Record<
      string,
      Record<string, unknown> & Record<string, unknown>[]
    >;
    bad.task.repo = "not a repo";
    bad.task.extra = 1;
    bad.sources[0].kind = "issue";
    (bad.learnings as unknown as Record<string, unknown>[])[0].body = "short";
    const error = (() => {
      try {
        add(db, bad);
      } catch (e) {
        return e as ShipwakeError;
      }
    })();
    expect(error?.details).toEqual([
      "$.task.repo: must be owner/name",
      "$.task.extra: unknown field",
      "$.sources[0].kind: must be one of pr, commit",
      "$.learnings[0].body: must have at least 20 characters",
    ]);
    expect(rows(db, tasks)).toBe(0);
    expect(validate({ sources: [] })).toEqual({
      ok: false,
      errors: ["$.task: is required", "$.sources: needs at least 1 item(s)"],
    });
  });

  it("rolls the whole entry back when something fails in the middle", () => {
    const db = memoryDb();
    // an invalid kind passes the schema only through a cast; resolve() refuses it inside the transaction
    const e = entry({}, { technologies: [{ name: "Fine" }, { name: "Seed-less", kind: "gizmo" as "tool" }] });
    expect(() => add(db, e)).toThrow();
    expect(rows(db, tasks)).toBe(0);
    expect(rows(db, technologies)).toBe(0);
  });

  it("keeps the full-text index in sync through inserts, updates and deletes", () => {
    const db = memoryDb();
    const r = add(db, entry({ summary: "Customers saw a zebra-striped banner in checkout." }));
    expect(search(db, "zebra")).toHaveLength(1);
    add(db, entry({ summary: "Customers saw a giraffe banner in checkout." }));
    expect(search(db, "zebra")).toHaveLength(0);
    expect(search(db, "giraffe")).toHaveLength(1);
    db.update(learnings)
      .set({ body: "Pelican spotted in the order calculate hook." })
      .where(eq(learnings.taskId, r.task_id))
      .run();
    expect(search(db, "pelican").map((x) => x.type)).toEqual(["learning"]);
    db.delete(learnings).run();
    db.delete(tasks).run();
    expect(search(db, "giraffe")).toHaveLength(0);
    expect(search(db, "pelican")).toHaveLength(0);
    expect(db.all<{ n: number }>(sql`SELECT count(*) AS n FROM tasks_fts WHERE tasks_fts MATCH 'giraffe'`)).toEqual([
      { n: 0 },
    ]);
  });
});

describe("search", () => {
  it("expands technology aliases and ranks with highlighted snippets", () => {
    const db = memoryDb();
    add(db, entry());
    add(
      db,
      entry(
        {
          ticket: "SHOP-2",
          title: "Rename the storefront",
          summary: "Renamed the storefront in the platform settings.",
        },
        {
          sources: [{ repo: "acme/shop", kind: "pr", ref: "2" }],
          technologies: [{ name: "Demandware" }],
          learnings: [],
        },
      ),
    );
    merge(db, "Demandware", "Salesforce Commerce Cloud");
    expect(search(db, "demandware").length).toBeGreaterThan(0);
    expect(search(db, "shipping").some((r) => r.snippet.includes("\x02shipping\x03"))).toBe(true);
    expect(search(db, "salesforce commerce cloud").length).toBeGreaterThan(0);
    expect(search(db, "cart tot")).toHaveLength(1);
    expect(search(db, '"unbalanced (quote')).toEqual([]);
  });

  it("ranks a title match above a body match and can keep one technology", () => {
    const db = memoryDb();
    add(
      db,
      entry(
        { title: "Webhook retries", ticket: "SHOP-2" },
        { sources: [{ repo: "acme/shop", kind: "pr", ref: "2" }], learnings: [] },
      ),
    );
    add(db, entry({ summary: "Mentions webhook once in the summary text." }, { learnings: [] }));
    const results = search(db, "webhook");
    expect(results.map((r) => r.title)).toEqual(["Webhook retries", "Fix the cart total"]);
    const node = db.select({ id: technologies.id }).from(technologies).where(eq(technologies.name, "Node.js")).get()!;
    expect(search(db, "webhook", { techId: node.id })).toHaveLength(2);
  });
});

describe("schema/entry.schema.json", () => {
  it("is generated from the Zod entry schema (regenerate: npm run shipwake -- schema > schema/entry.schema.json)", () => {
    expect(JSON.parse(readFileSync(ENTRY_SCHEMA, "utf8"))).toEqual(entryJsonSchema());
  });

  it("says that shipwake add takes one entry or an array of entries", () => {
    const schema = entryJsonSchema() as { oneOf: unknown[]; $defs: { entry: { type: string; required: string[] } } };
    expect(schema.oneOf).toEqual([
      { $ref: "#/$defs/entry" },
      expect.objectContaining({ type: "array", items: { $ref: "#/$defs/entry" } }),
    ]);
    expect(schema.$defs.entry).toMatchObject({ type: "object", required: ["task", "sources"] });
  });
});
