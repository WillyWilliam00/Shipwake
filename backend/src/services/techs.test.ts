import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { learnings, taskTech, tasks, technologies, techAliases } from "../db/schema.ts";
import { entry, memoryDb, rows } from "../test-helpers.ts";
import { editLearning, editTask } from "./edit.ts";
import { add } from "./entries.ts";
import { search } from "./search.ts";
import {
  deleteTech,
  expansions,
  ignoreTech,
  isIgnored,
  listIgnored,
  listTechs,
  lookup,
  merge,
  normalize,
  resolve,
  unignoreTech,
} from "./techs.ts";

const techRow = (db: ReturnType<typeof memoryDb>, id: number) =>
  db.select().from(technologies).where(eq(technologies.id, id)).get()!;

describe("technologies", () => {
  it("normalize keeps only letters and digits, spelling out # and +", () => {
    expect(normalize(" Node.js ")).toBe("nodejs");
    expect(normalize("Salesforce Commerce-Cloud")).toBe("salesforcecommercecloud");
    expect(normalize("C#")).toBe("csharp");
    expect(normalize("C++")).toBe("cplusplus");
    expect(normalize("Ünïcode_Tool")).toBe("ünïcodetool");
  });

  it("has no built-in list: well-known names are new too, and aliases come only from merges", () => {
    const db = memoryDb();
    const sfcc = resolve(db, "SFCC", "platform");
    const demandware = resolve(db, "Demandware");
    expect(demandware).not.toBe(sfcc);
    expect(techRow(db, sfcc)).toMatchObject({ name: "SFCC", isNew: true, kind: "platform" });
    expect(techRow(db, resolve(db, "TypeScript")).isNew).toBe(true);
    merge(db, "SFCC", "Demandware");
    expect(resolve(db, "sfcc")).toBe(demandware);
    expect(resolve(db, "S.F.C.C.")).toBe(demandware);
  });

  it("creates unknown technologies as new, found again by any spelling", () => {
    const db = memoryDb();
    const id = resolve(db, "Hyper Widget", "library");
    expect(techRow(db, id).isNew).toBe(true);
    expect(resolve(db, "hyper-widget")).toBe(id);
    expect(() => resolve(db, "Other", "gadget")).toThrow(/invalid kind/);
    expect(() => resolve(db, "  ...  ")).toThrow(/invalid technology name/);
  });

  it("merge moves links, keeps the old name as an alias and updates the search text", () => {
    const db = memoryDb();
    add(
      db,
      entry(
        {},
        {
          technologies: [{ name: "Postgres SQL DB" }],
          learnings: [
            {
              title: "Use advisory locks for cron",
              body: "pg_try_advisory_lock prevents two cron runs from overlapping on the same DB.",
              technologies: ["Postgres SQL DB"],
            },
          ],
        },
      ),
    );
    add(
      db,
      entry(
        { ticket: "SHOP-2" },
        {
          sources: [{ repo: "acme/shop", kind: "pr", ref: "11" }],
          technologies: [{ name: "PostgreSQL" }],
          learnings: [],
        },
      ),
    );
    expect(merge(db, "Postgres SQL DB", "postgresql")).toEqual({
      merged: "Postgres SQL DB",
      into: "PostgreSQL",
      tasks: 1,
      learnings: 1,
    });
    expect(lookup(db, "Postgres SQL DB")?.name).toBe("PostgreSQL");
    expect(rows(db, technologies, eq(technologies.name, "Postgres SQL DB"))).toBe(0);
    expect(db.select({ techs: tasks.techs }).from(tasks).orderBy(tasks.id).all()).toEqual([
      { techs: "PostgreSQL" },
      { techs: "PostgreSQL" },
    ]);
    expect(expansions(db, "postgres sql db")).toContain("Postgres SQL DB");
    expect(listTechs(db).find((t) => t.name === "PostgreSQL")?.is_new).toBe(false);
    expect(resolve(db, "Postgres SQL DB")).toBe(lookup(db, "PostgreSQL")?.id);
    expect(() => merge(db, "PostgreSQL", "postgre-sql")).toThrow(/already the same/);
    expect(() => merge(db, "Nope", "PostgreSQL")).toThrow(/unknown technology/);
  });

  it("lists unused technologies and deletes them only once nothing uses them", () => {
    const db = memoryDb();
    const r = add(db, entry({}, { learnings: [] }));
    editTask(db, r.task_id, { technologies: { remove: ["node.js"] } });
    expect(
      listTechs(db)
        .filter((x) => !x.tasks && !x.learnings)
        .map((x) => x.name),
    ).toEqual(["Node.js"]);
    expect(() => deleteTech(db, "Salesforce Commerce Cloud")).toThrow(/still linked to 1 task/);
    expect(deleteTech(db, "NodeJS")).toEqual({ deleted: "Node.js", aliases: 1 });
    expect(rows(db, techAliases, eq(techAliases.alias, "Node.js"))).toBe(0);
  });
});

/** A task and a learning both tagged with an invented "Account Manager" service (aka "AcctMgr"). */
function withAccountManager() {
  const db = memoryDb();
  add(
    db,
    entry(
      {},
      {
        technologies: [
          { name: "Account Manager", kind: "service" },
          { name: "Node.js", kind: "platform" },
          { name: "Login Widget", kind: "library", parent: "Account Manager" },
        ],
        learnings: [
          {
            title: "Session cookies expire with the login",
            body: "The account session cookie is renewed at login only, so a long checkout must refresh it explicitly.",
            technologies: ["Account Manager"],
          },
        ],
      },
    ),
  );
  add(
    db,
    entry(
      { ticket: "SHOP-2" },
      { sources: [{ repo: "acme/shop", kind: "pr", ref: "11" }], technologies: [{ name: "AcctMgr" }] },
    ),
  );
  merge(db, "AcctMgr", "Account Manager");
  return db;
}

describe("not a technology", () => {
  it("unlinks the technology everywhere, deletes it and remembers all its names", () => {
    const db = withAccountManager();
    expect(ignoreTech(db, "account manager")).toEqual({
      ignored: "Account Manager",
      names: ["Account Manager", "AcctMgr"],
      tasks: 2,
      learnings: 1,
    });
    expect(lookup(db, "Account Manager")).toBeUndefined();
    expect(lookup(db, "AcctMgr")).toBeUndefined();
    expect(isIgnored(db, "acctmgr") && isIgnored(db, "ACCOUNT-MANAGER")).toBe(true);
    expect(
      db
        .select({ techs: tasks.techs })
        .from(tasks)
        .orderBy(tasks.id)
        .all()
        .map((r) => r.techs),
    ).toEqual(["Login Widget, Node.js", "Salesforce Commerce Cloud"]);
    expect(db.select({ techs: learnings.techs }).from(learnings).get()?.techs).toBe("");
    expect(listTechs(db).find((x) => x.name === "Login Widget")?.parent).toBeNull();
    expect(search(db, "AcctMgr")).toHaveLength(0);
    expect(listIgnored(db).map((x) => [x.name, x.aliases])).toEqual([["Account Manager", ["AcctMgr"]]]);
  });

  it("shipwake add drops ignored names (also as parent or in learnings) and reports them", () => {
    const db = withAccountManager();
    ignoreTech(db, "Account Manager");
    const r = add(
      db,
      entry(
        { ticket: "SHOP-3" },
        {
          sources: [{ repo: "acme/shop", kind: "pr", ref: "12" }],
          technologies: [
            { name: "acctmgr", kind: "service" },
            { name: "Login Widget", parent: "Account Manager" },
          ],
          learnings: [
            {
              title: "Another learning here",
              body: "A learning that names an ignored technology among its technologies.",
              technologies: ["Account Manager", "Node.js"],
            },
          ],
        },
      ),
    );
    expect(r.ignored_technologies.sort()).toEqual(["Account Manager", "acctmgr"]);
    expect(lookup(db, "Account Manager")).toBeUndefined();
    const linked = db
      .select({ name: technologies.name })
      .from(taskTech)
      .innerJoin(technologies, eq(technologies.id, taskTech.techId))
      .where(eq(taskTech.taskId, r.task_id))
      .orderBy(technologies.name)
      .all();
    expect(linked.map((x) => x.name)).toEqual(["Login Widget", "Node.js"]);
    expect(add(db, entry()).ignored_technologies).toEqual([]);
  });

  it("edits refuse an ignored name; unignore restores the whole group", () => {
    const db = withAccountManager();
    ignoreTech(db, "Account Manager");
    expect(() => editTask(db, 1, { technologies: { add: ["AcctMgr"] } })).toThrow(/not a technology/);
    expect(() => editLearning(db, 1, { technologies: { add: ["Account Manager"] } })).toThrow(/not a technology/);
    expect(unignoreTech(db, "acctmgr")).toEqual({
      unignored: "Account Manager",
      names: ["Account Manager", "AcctMgr"],
    });
    expect(isIgnored(db, "Account Manager")).toBe(false);
    expect(() => unignoreTech(db, "Account Manager")).toThrow(/not ignored/);
    add(
      db,
      entry(
        { ticket: "SHOP-9" },
        { sources: [{ repo: "acme/shop", kind: "pr", ref: "19" }], technologies: [{ name: "Account Manager" }] },
      ),
    );
    expect(lookup(db, "Account Manager")).toBeDefined();
  });

  it("a name Shipwake does not know yet can be ignored in advance", () => {
    const db = memoryDb();
    expect(ignoreTech(db, "Quarterly Report")).toEqual({
      ignored: "Quarterly Report",
      names: ["Quarterly Report"],
      tasks: 0,
      learnings: 0,
    });
    expect(add(db, entry({}, { technologies: [{ name: "quarterly-report" }] })).ignored_technologies).toEqual([
      "quarterly-report",
    ]);
    expect(() => ignoreTech(db, " .. ")).toThrow(/invalid technology name/);
  });
});
