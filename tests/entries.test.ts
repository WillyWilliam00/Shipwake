import assert from "node:assert/strict";
import { test } from "node:test";
import { all, get } from "../src/db.ts";
import { add, EntryError, taskKey, validate } from "../src/entries.ts";
import { search } from "../src/search.ts";
import { entry, memoryDb } from "./helpers.ts";

const counts = (db: ReturnType<typeof memoryDb>) => Object.fromEntries(
  ["tasks", "sources", "learnings", "technologies", "tech_aliases", "task_tech", "learning_tech"].map((t) => [t, get(db, `SELECT count(*) AS n FROM ${t}`).n]));

test("adding the same entry twice changes nothing", () => {
  const db = memoryDb();
  const first = add(db, entry());
  const before = counts(db);
  const snapshot = all(db, "SELECT * FROM tasks");
  const second = add(db, entry());
  assert.equal(first.action, "created");
  assert.equal(second.action, "unchanged");
  assert.equal(second.task_id, first.task_id);
  assert.deepEqual(counts(db), before);
  assert.deepEqual(all(db, "SELECT * FROM tasks"), snapshot);
});

test("one task per ticket: a second PR for the same ticket joins the task", () => {
  const db = memoryDb();
  const a = add(db, entry());
  const b = add(db, entry({ ticket: "shop-1", title: "Fix the cart total and the mini cart" }, {
    sources: [{ repo: "acme/shop", kind: "pr", ref: "12", merged_at: "2026-11-05T09:00:00Z" }],
  }));
  assert.equal(b.task_id, a.task_id);
  assert.equal(b.action, "updated");
  const task = get(db, "SELECT * FROM tasks WHERE id = ?", [a.task_id]);
  assert.equal(task.title, "Fix the cart total and the mini cart");
  assert.equal(task.first_at, "2026-11-02T10:00:00Z");
  assert.equal(task.last_at, "2026-11-05T09:00:00Z");
  assert.equal(get(db, "SELECT count(*) AS n FROM task_sources WHERE task_id = ?", [a.task_id]).n, 2);
});

test("tasks without a ticket get a stable key from their earliest source", () => {
  const e = entry({ ticket: null }, {
    sources: [
      { repo: "acme/shop", kind: "commit", ref: "bbbbbbbbbbbbbbbbbbbb", merged_at: "2026-11-03T00:00:00Z" },
      { repo: "acme/shop", kind: "pr", ref: "#7", merged_at: "2026-11-01T00:00:00Z" },
    ],
  });
  assert.equal(taskKey(e), "~pr:acme/shop#7");
  assert.equal(taskKey({ ...e, sources: [...e.sources].reverse() }), "~pr:acme/shop#7");
  const db = memoryDb();
  assert.equal(add(db, e).task_id, add(db, e).task_id);
});

test("technology names are normalized through aliases", () => {
  const db = memoryDb();
  const r = add(db, entry());
  const names = all(db, "SELECT t.name FROM task_tech x JOIN technologies t ON t.id = x.tech_id WHERE x.task_id = ? ORDER BY t.name", [r.task_id]).map((x) => x.name);
  assert.deepEqual(names, ["Node.js", "Salesforce Commerce Cloud"]);
  assert.deepEqual(r.new_technologies, []);
  const r2 = add(db, entry({ ticket: "SHOP-9" }, { sources: [{ repo: "acme/shop", kind: "pr", ref: "99" }], technologies: [{ name: "Brand New Thing" }] }));
  assert.deepEqual(r2.new_technologies, ["Brand New Thing"]);
});

test("adding marks queued sources as done", () => {
  const db = memoryDb();
  db.prepare("INSERT INTO sources(repo, kind, ref) VALUES ('acme/shop', 'pr', '10')").run();
  add(db, entry());
  assert.equal(get(db, "SELECT state FROM sources WHERE ref = '10'").state, "done");
});

test("invalid entries are rejected with every error and write nothing", () => {
  const db = memoryDb();
  const bad: any = entry();
  bad.task.repo = "not a repo";
  bad.task.extra = 1;
  bad.sources[0].kind = "issue";
  bad.learnings[0].body = "short";
  assert.throws(() => add(db, bad), (e: EntryError) => e.errors.length === 4);
  assert.equal(get(db, "SELECT count(*) AS n FROM tasks").n, 0);
  assert.deepEqual(validate({ sources: [] }), ["$.task: is required", "$.sources: needs at least 1 item(s)"]);
});

test("a failure in the middle of an entry rolls the whole entry back", () => {
  const db = memoryDb();
  const e = entry({}, { technologies: [{ name: "Fine" }, { name: "Bad", kind: "gizmo" as any }] });
  assert.throws(() => add(db, e));
  assert.equal(get(db, "SELECT count(*) AS n FROM tasks").n, 0);
  assert.equal(get(db, "SELECT count(*) AS n FROM technologies").n, 0);
});

test("full-text index follows inserts, updates and deletes", () => {
  const db = memoryDb();
  const r = add(db, entry({ summary: "Customers saw a zebra-striped banner in checkout." }));
  assert.equal(search(db, "zebra").length, 1);
  add(db, entry({ summary: "Customers saw a giraffe banner in checkout." }));
  assert.equal(search(db, "zebra").length, 0);
  assert.equal(search(db, "giraffe").length, 1);
  db.prepare("UPDATE learnings SET body = 'Pelican spotted in the order calculate hook.' WHERE task_id = ?").run(r.task_id);
  assert.deepEqual(search(db, "pelican").map((x) => x.type), ["learning"]);
  db.prepare("DELETE FROM learnings").run();
  db.prepare("DELETE FROM tasks").run();
  assert.equal(search(db, "giraffe").length, 0);
  assert.equal(search(db, "pelican").length, 0);
  assert.equal(get(db, "SELECT count(*) AS n FROM tasks_fts WHERE tasks_fts MATCH 'giraffe'").n, 0);
});

test("search expands technology aliases and ranks with snippets", () => {
  const db = memoryDb();
  add(db, entry());
  const results = search(db, "demandware");
  assert.ok(results.length >= 1);
  assert.ok(search(db, "shipping").some((r) => r.snippet.includes("\x02shipping\x03")), "matches are marked in snippets");
  assert.ok(search(db, "salesforce commerce cloud").length >= 1);
  assert.equal(search(db, "cart tot").length, 1, "prefix matching for live search");
  assert.deepEqual(search(db, '"unbalanced (quote'), [], "user input never breaks the FTS syntax");
});
