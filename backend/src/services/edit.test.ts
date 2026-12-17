import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { learnings, learningTech, sources, tasks, taskSources } from "../db/schema.ts";
import { entry, memoryDb, rows } from "../test-helpers.ts";
import { deleteLearning, editLearning, editTask, splitCandidates, splitTask, ticketKeys } from "./edit.ts";
import { add } from "./entries.ts";
import { report, toMarkdown } from "./report.ts";
import { search } from "./search.ts";
import { taskDetail } from "./tasks.ts";

const learningCount = (db: ReturnType<typeof memoryDb>, q: string) =>
  search(db, q).filter((x) => x.type === "learning").length;

describe("learning edit and delete", () => {
  it("fixes a wrong title, keywords and technologies; search follows; delete removes it", () => {
    const db = memoryDb();
    const id = add(db, entry()).learnings[0];
    expect(learningCount(db, "shipping discounts apply")).toBe(1);
    const e = editLearning(db, id, {
      title: "Shipping promotions run after tax",
      keywords: { set: ["promo order", "tax first"] },
      technologies: { add: ["Brand New Tool"], remove: ["salesforce commerce cloud"] },
    });
    expect(e.changed).toEqual(["title", "keywords", "technologies"]);
    expect(e.new_technologies).toEqual(["Brand New Tool"]);
    expect(db.select().from(learnings).where(eq(learnings.id, id)).get()).toMatchObject({
      title: "Shipping promotions run after tax",
      keywords: "promo order, tax first",
      techs: "Brand New Tool",
    });
    expect(learningCount(db, "promo order")).toBe(1);
    expect(learningCount(db, "calculate hook")).toBe(1);
    expect(learningCount(db, "Salesforce")).toBe(0);
    expect(editLearning(db, id, { keywords: { add: ["tax first"] } }).action).toBe("unchanged");
    expect(() => editLearning(db, id, { title: "abc" })).toThrow(/at least 5/);
    expect(() => editLearning(db, id, { technologies: { remove: ["Nope"] } })).toThrow(/unknown technology/);
    expect(deleteLearning(db, id).title).toBe("Shipping promotions run after tax");
    expect(search(db, "promo order")).toHaveLength(0);
    expect(rows(db, learningTech)).toBe(0);
    expect(() => deleteLearning(db, id)).toThrow(/not found/);
  });

  it("replaces the technologies with a list (the web UI's form)", () => {
    const db = memoryDb();
    const id = add(db, entry()).learnings[0];
    const e = editLearning(db, id, { technologies: { set: ["Salesforce Commerce-Cloud", "Brand New Tool"] } });
    expect(e.changed).toEqual(["technologies"]);
    expect(taskDetail(db, 1).learnings[0].technologies.map((t) => t.name)).toEqual([
      "Brand New Tool",
      "Salesforce Commerce Cloud",
    ]);
  });
});

describe("task edit", () => {
  it("changes text, removes keywords and technologies", () => {
    const db = memoryDb();
    const r = add(db, entry({ keywords: ["mini cart", "totals"] }, { learnings: [] }));
    const e = editTask(db, r.task_id, {
      summary: "The cart total now includes shipping promotions everywhere.",
      keywords: { remove: ["TOTALS"], add: ["subtotal"] },
      technologies: { remove: ["node.js"] },
    });
    expect(e.changed).toEqual(["summary", "keywords", "technologies"]);
    const t = taskDetail(db, r.task_id);
    expect(t.keywords).toEqual(["mini cart", "subtotal"]);
    expect(t.technologies.map((x) => x.name)).toEqual(["Salesforce Commerce Cloud"]);
    expect(search(db, "everywhere")).toHaveLength(1);
    expect(search(db, "totals")).toHaveLength(0);
    expect(search(db, "node")).toHaveLength(0);
    expect(() => editTask(db, r.task_id, { title: "x" })).toThrow(/at least 3/);
    expect(() => editTask(db, 999, { title: "Something" })).toThrow(/not found/);
  });
});

describe("a PR closing several tickets", () => {
  it("is one entry per ticket with the same source", () => {
    const db = memoryDb();
    const pr = {
      repo: "acme/shop",
      kind: "pr" as const,
      ref: "20",
      merged_at: "2026-11-10T10:00:00Z",
      url: "https://github.com/acme/shop/pull/20",
    };
    const a = add(db, entry({ ticket: "SHOP-5", title: "Fix the coupon rounding" }, { sources: [pr], learnings: [] }));
    const b = add(
      db,
      entry({ ticket: "SHOP-6", title: "Show the coupon code in the summary" }, { sources: [pr], learnings: [] }),
    );
    expect(a.task_id).not.toBe(b.task_id);
    expect(rows(db, sources)).toBe(1);
    expect(rows(db, taskSources)).toBe(2);
    expect(taskDetail(db, a.task_id).sources.map((s) => [s.ref, s.tasks.map((x) => x.ticket)])).toEqual([
      ["20", ["SHOP-6"]],
    ]);
    expect(taskDetail(db, b.task_id).related.map((x) => x.ticket)).toEqual(["SHOP-5"]);
    expect(
      add(
        db,
        entry({ ticket: "SHOP-6", title: "Show the coupon code in the summary" }, { sources: [pr], learnings: [] }),
      ).action,
    ).toBe("unchanged");
    const c = add(
      db,
      entry(
        { ticket: "SHOP-7", title: "Unrelated" },
        { sources: [{ repo: "acme/shop", kind: "pr", ref: "21" }], learnings: [] },
      ),
    );
    expect(
      add(
        db,
        entry(
          { ticket: "SHOP-7", title: "Unrelated" },
          { sources: [{ repo: "acme/shop", kind: "pr", ref: "21" }, pr], learnings: [] },
        ),
      ).action,
    ).toBe("updated");
    expect(taskDetail(db, c.task_id).last_at).toBe("2026-11-10T10:00:00Z");
    const hit = search(db, "coupon rounding").find((r) => r.type === "task")!;
    expect(hit.sources.map((s) => [s.ref, s.tasks.map((x) => x.ticket).sort()])).toEqual([
      ["20", ["SHOP-6", "SHOP-7"]],
    ]);
    expect(toMarkdown(report(db, new Date("2026-01-01")))).toMatch(
      /SHOP-5: Fix the coupon rounding .*\[acme\/shop#20; same source as SHOP-6, SHOP-7\]/,
    );
  });
});

describe("task split", () => {
  /** One task recorded with three tickets in one, and an earlier task of its own for one of them. */
  function combined() {
    const db = memoryDb();
    add(
      db,
      entry(
        {
          repo: "acme/api",
          ticket: "API-580",
          title: "Store import dates in UTC",
          summary: "An earlier fix for the import timezone, recorded on its own.",
        },
        {
          sources: [{ repo: "acme/api", kind: "pr", ref: "31", merged_at: "2026-09-01T10:00:00Z" }],
          technologies: [],
          learnings: [],
        },
      ),
    );
    const r = add(
      db,
      entry(
        {
          repo: "acme/api",
          ticket: "API-578 API-580 API-591",
          title: "Harden the order import",
          summary:
            "Three tickets fixed by one pull request: duplicate rows, a wrong timezone and a missing index on the import table.",
          keywords: ["order import"],
        },
        {
          sources: [
            { repo: "acme/api", kind: "pr", ref: "40", merged_at: "2026-10-01T10:00:00Z" },
            { repo: "acme/api", kind: "commit", ref: "abc123", merged_at: "2026-10-02T10:00:00Z" },
          ],
          technologies: [{ name: "PostgreSQL" }, { name: "Node.js" }],
          learnings: [
            {
              title: "Upserts need a unique key",
              body: "ON CONFLICT only works against a unique index; add the index before relying on the upsert.",
              technologies: ["PostgreSQL"],
            },
          ],
        },
      ),
    );
    add(
      db,
      entry(
        {
          repo: "acme/api",
          ticket: "API-600 follow-up",
          title: "Not a list of keys",
          summary: "A ticket field with words is left alone by split.",
        },
        {
          sources: [{ repo: "acme/api", kind: "pr", ref: "50" }],
          learnings: [],
        },
      ),
    );
    return { db, id: r.task_id };
  }

  it("makes one task per key with the same sources, copied text and learnings; an existing key keeps its text", () => {
    const { db, id } = combined();
    expect(ticketKeys("API-1 api-2, API-1")).toEqual(["API-1", "API-2"]);
    expect(ticketKeys("API-600 follow-up")).toBeNull();
    expect(splitCandidates(db).map((c) => [c.id, c.keys])).toEqual([[id, ["API-578", "API-580", "API-591"]]]);
    expect(() => splitTask(db, 3)).toThrow(/nothing to split/);
    const r = splitTask(db, id);
    expect(r.tasks.map((x) => [x.ticket, x.action])).toEqual([
      ["API-578", "created"],
      ["API-580", "merged"],
      ["API-591", "created"],
    ]);
    expect(rows(db, tasks, eq(tasks.id, id))).toBe(0);
    for (const x of r.tasks) {
      const t = taskDetail(db, x.id);
      expect(t.sources.map((s) => s.ref).filter((ref) => ref !== "31")).toEqual(["40", "abc123"]);
      expect(t.technologies.map((y) => y.name)).toEqual(["Node.js", "PostgreSQL"]);
      expect(t.learnings.map((l) => l.title)).toEqual(["Upserts need a unique key"]);
      expect(t.sources.find((s) => s.ref === "40")!.tasks).toHaveLength(2);
    }
    const existing = taskDetail(db, 1);
    expect(existing).toMatchObject({
      title: "Store import dates in UTC",
      first_at: "2026-09-01T10:00:00Z",
      last_at: "2026-10-02T10:00:00Z",
    });
    expect(taskDetail(db, r.tasks[0].id)).toMatchObject({ title: "Harden the order import", ticket: "API-578" });
    expect(search(db, "API-591").filter((x) => x.type === "task")).toHaveLength(1);
    expect(learningCount(db, "unique index")).toBe(3);
    expect(splitCandidates(db)).toEqual([]);
  });
});
