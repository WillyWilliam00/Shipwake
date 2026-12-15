import assert from "node:assert/strict";
import { test } from "node:test";
import { all, get, transaction } from "../src/db.ts";
import { add } from "../src/entries.ts";
import { expansions, listTechs, lookup, merge, normalize, resolve, TechError } from "../src/techs.ts";
import { entry, memoryDb } from "./helpers.ts";

test("normalize strips everything but letters and digits", () => {
  assert.equal(normalize(" Node.js "), "nodejs");
  assert.equal(normalize("Salesforce Commerce-Cloud"), "salesforcecommercecloud");
  assert.equal(normalize("C#"), "csharp");
  assert.equal(normalize("C++"), "cplusplus");
  assert.notEqual(normalize("C#"), normalize("C"));
  assert.equal(normalize("Ünïcode_Tool"), "ünïcodetool");
});

test("seed aliases resolve to one known technology", () => {
  const db = memoryDb();
  const a = resolve(db, "SFCC");
  const b = resolve(db, "demandware");
  const c = resolve(db, "Salesforce B2C Commerce");
  assert.equal(a, b);
  assert.equal(b, c);
  const row = get(db, "SELECT * FROM technologies WHERE id = ?", [a]);
  assert.equal(row.name, "Salesforce Commerce Cloud");
  assert.equal(row.is_new, 0);
  assert.equal(row.kind, "platform");
});

test("unknown technologies are created as new, and found again by any spelling", () => {
  const db = memoryDb();
  const id = resolve(db, "Hyper Widget", "library");
  assert.equal(get(db, "SELECT is_new FROM technologies WHERE id = ?", [id]).is_new, 1);
  assert.equal(resolve(db, "hyper-widget"), id);
  assert.throws(() => resolve(db, "Other", "gadget"), TechError);
  assert.throws(() => resolve(db, "  ...  "), TechError);
});

test("seeded parents are created", () => {
  const db = memoryDb();
  const sfra = resolve(db, "SFRA");
  const parent = get(db, "SELECT p.name FROM technologies t JOIN technologies p ON p.id = t.parent_id WHERE t.id = ?", [sfra]);
  assert.equal(parent.name, "Salesforce Commerce Cloud");
});

test("merge moves links, keeps the old name as an alias and updates search text", () => {
  const db = memoryDb();
  add(db, entry({}, { technologies: [{ name: "Postgres SQL DB" }], learnings: [{ title: "Use advisory locks for cron", body: "pg_try_advisory_lock prevents two cron runs from overlapping on the same DB.", technologies: ["Postgres SQL DB"] }] }));
  add(db, entry({ ticket: "SHOP-2" }, { sources: [{ repo: "acme/shop", kind: "pr", ref: "11" }], technologies: [{ name: "PostgreSQL" }], learnings: [] }));
  const result = transaction(db, () => merge(db, "Postgres SQL DB", "postgres"));
  assert.deepEqual(result, { merged: "Postgres SQL DB", into: "PostgreSQL", tasks: 1, learnings: 1 });
  assert.equal(lookup(db, "Postgres SQL DB")!.name, "PostgreSQL");
  assert.equal(get(db, "SELECT count(*) AS n FROM technologies WHERE name = 'Postgres SQL DB'").n, 0);
  assert.equal(get(db, "SELECT count(*) AS n FROM task_tech x JOIN technologies t ON t.id = x.tech_id WHERE t.name = 'PostgreSQL'").n, 2);
  assert.deepEqual(all(db, "SELECT techs FROM tasks ORDER BY id").map((r) => r.techs), ["PostgreSQL", "PostgreSQL"]);
  assert.ok(expansions(db, "postgres sql db").includes("Postgres SQL DB"));
  assert.equal(listTechs(db).find((t) => t.name === "PostgreSQL")!.is_new, false);
  // adding the old name again now lands on the merged technology
  assert.equal(resolve(db, "Postgres SQL DB"), lookup(db, "PostgreSQL")!.id);
  assert.throws(() => merge(db, "PostgreSQL", "postgres"), TechError);
  assert.throws(() => merge(db, "Nope", "PostgreSQL"), TechError);
});
