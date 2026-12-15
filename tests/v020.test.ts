// devlog 0.2.0: many-to-many sources, split of multi-ticket tasks, learning and task edits, repository approval.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { main } from "../src/cli.ts";
import { collect, queue, queueCounts, type Gh } from "../src/collect.ts";
import { defaultConfig, loadConfig, saveConfig } from "../src/config.ts";
import { all, connect, get, migrate, migrations, schemaVersion } from "../src/db.ts";
import { dataChecks } from "../src/doctor.ts";
import { deleteLearning, deleteTech, editLearning, editTask, EditError, splitCandidates, splitTask, ticketKeys } from "../src/edit.ts";
import { add } from "../src/entries.ts";
import * as queries from "../src/queries.ts";
import { approveRepo, awaitingApproval, excludeRepo, listRepos, syncRepos } from "../src/repos.ts";
import { report, toMarkdown } from "../src/report.ts";
import { search } from "../src/search.ts";
import { listTechs } from "../src/techs.ts";
import { entry, memoryDb, tempDir } from "./helpers.ts";

const tmp = () => tempDir("devlog-020-");

/** A database exactly as devlog 0.1.0 left it: schema 1, one task recorded with three tickets in one. */
function v010Database(path: string) {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(readFileSync(join(import.meta.dirname, "..", "src", "migrations", "0001_init.sql"), "utf8"));
  db.exec("PRAGMA user_version = 1");
  db.exec(`
    INSERT INTO technologies(id, name, kind, is_new) VALUES (1, 'PostgreSQL', 'platform', 0), (2, 'Node.js', 'platform', 0);
    INSERT INTO tech_aliases(alias_norm, alias, tech_id) VALUES ('postgresql', 'PostgreSQL', 1), ('nodejs', 'Node.js', 2);
    INSERT INTO tasks(id, repo, key, ticket, title, summary, keywords, techs, first_at, last_at)
      VALUES (1, 'acme/api', 'API-578 API-580 API-591', 'API-578 API-580 API-591', 'Harden the order import',
              'Three tickets fixed by one pull request: duplicate rows, a wrong timezone and a missing index on the import table.',
              'order import, idempotent', 'Node.js, PostgreSQL', '2026-10-01T10:00:00Z', '2026-10-02T10:00:00Z'),
             (2, 'acme/api', 'API-580', 'API-580', 'Store import dates in UTC', 'An earlier fix for the import timezone, recorded on its own.',
              '', '', '2026-09-01T10:00:00Z', '2026-09-01T10:00:00Z'),
             (3, 'acme/api', 'API-600', 'API-600 follow-up', 'Not a list of keys', 'A ticket field with words is left alone by split.', '', '', NULL, NULL);
    INSERT INTO task_tech VALUES (1, 1), (1, 2);
    INSERT INTO sources(id, task_id, repo, kind, ref, merged_at, state) VALUES
      (1, 1, 'acme/api', 'pr', '40', '2026-10-01T10:00:00Z', 'done'),
      (2, 1, 'acme/api', 'commit', 'abc123', '2026-10-02T10:00:00Z', 'done'),
      (3, 2, 'acme/api', 'pr', '31', '2026-09-01T10:00:00Z', 'done'),
      (4, NULL, 'acme/api', 'pr', '41', '2026-10-05T10:00:00Z', 'pending'),
      (5, NULL, 'acme/web', 'pr', '7', '2026-10-05T10:00:00Z', 'skipped'),
      (6, NULL, 'newco/tool', 'pr', '3', '2026-10-06T10:00:00Z', 'pending'),
      (7, NULL, 'newco/tool', 'commit', 'def456', '2026-10-06T10:00:00Z', 'pending');
    INSERT INTO learnings(id, task_id, title, body, keywords, techs, learned_at)
      VALUES (1, 1, 'Upserts need a unique key', 'ON CONFLICT only works against a unique index; add the index before relying on the upsert.', 'ON CONFLICT', 'PostgreSQL', '2026-10-02T10:00:00Z');
    INSERT INTO learning_tech VALUES (1, 1);
  `);
  db.close();
}

test("migration from a 0.1.0 database: links move to task_sources, repos get a state, nothing is split silently", () => {
  const dir = tmp();
  const path = join(dir, "devlog.db");
  v010Database(path);
  const db = connect(path); // migrates, backing up first
  assert.equal(schemaVersion(db), migrations().at(-1)!.version);
  assert.ok(readdirSync(dir).some((f) => f.startsWith("devlog.db.bak-v1-")), "backup of the 0.1.0 database");
  assert.ok(!all(db, "PRAGMA table_info(sources)").some((c) => c.name === "task_id"), "sources.task_id is gone");
  assert.deepEqual(all(db, "SELECT task_id, source_id FROM task_sources ORDER BY source_id").map((r) => [r.task_id, r.source_id]), [[1, 1], [1, 2], [2, 3]]);
  // recorded or handled repos are approved; a repo with only queued sources waits for the owner
  assert.deepEqual(Object.fromEntries(all(db, "SELECT name, state FROM repos").map((r) => [r.name, r.state])),
    { "acme/api": "approved", "acme/web": "approved", "newco/tool": "pending-approval" });
  assert.deepEqual(queueCounts(db), { pending: 1, awaiting_approval: 2, done: 3, skipped: 1 });
  assert.deepEqual(queue(db).map((s) => s.ref), ["41"]);
  // the multi-key task is still one task, flagged for `devlog task split`
  assert.equal(get(db, "SELECT count(*) AS n FROM tasks").n, 3);
  assert.deepEqual(splitCandidates(db).map((c) => [c.id, c.keys]), [[1, ["API-578", "API-580", "API-591"]]]);
  assert.equal(search(db, "timezone").length, 2, "full-text index survives the migration");
  db.close();
  const checks = Object.fromEntries(dataChecks(path).map((c) => [c.id, c]));
  assert.equal(checks.repos.ok, false);
  assert.match(checks.repos.detail, /newco\/tool \(1 PRs, 1 commits\)/);
  assert.equal(checks.repos.needs, "human");
  assert.equal(checks.tickets.ok, false);
  assert.match(checks.tickets.fix!, /devlog task split 1/);
  assert.equal(checks.tickets.required, false, "warnings: doctor still passes");
});

test("task split: one task per key, same sources, copied text and learnings; an existing key keeps its text", () => {
  const dir = tmp();
  const path = join(dir, "devlog.db");
  v010Database(path);
  const db = connect(path);
  assert.deepEqual(ticketKeys("API-1 api-2, API-1"), ["API-1", "API-2"]);
  assert.equal(ticketKeys("API-600 follow-up"), null);
  assert.throws(() => splitTask(db, 3), EditError);
  const r = splitTask(db, 1);
  assert.deepEqual(r.tasks.map((x) => [x.ticket, x.action]), [["API-578", "created"], ["API-580", "merged"], ["API-591", "created"]]);
  assert.equal(get(db, "SELECT count(*) AS n FROM tasks WHERE id = 1").n, 0, "the combined task is gone");
  for (const x of r.tasks) {
    const t = queries.task(db, x.id)!;
    assert.deepEqual(t.sources.map((s: any) => s.ref).filter((ref: string) => ref !== "31"), ["40", "abc123"]);
    assert.deepEqual(t.techs.map((y: any) => y.name), ["Node.js", "PostgreSQL"]);
    assert.deepEqual(t.learnings.map((l: any) => l.title), ["Upserts need a unique key"]);
    // every source lists the other two tasks
    assert.equal(t.sources.find((s: any) => s.ref === "40").tasks.length, 2);
  }
  const existing = queries.task(db, 2)!;
  assert.equal(existing.title, "Store import dates in UTC", "an existing task keeps its own text");
  assert.equal(existing.first_at, "2026-09-01T10:00:00Z");
  assert.equal(existing.last_at, "2026-10-02T10:00:00Z");
  const created = queries.task(db, r.tasks[0].id)!;
  assert.equal(created.title, "Harden the order import");
  assert.equal(created.ticket, "API-578");
  assert.equal(search(db, "API-591").filter((x) => x.type === "task").length, 1);
  assert.equal(search(db, "unique index").filter((x) => x.type === "learning").length, 3, "learnings are copied to each task");
  assert.deepEqual(splitCandidates(db), []);
});

test("a PR closing several tickets: one entry per ticket with the same source", () => {
  const db = memoryDb();
  const pr = { repo: "acme/shop", kind: "pr" as const, ref: "20", merged_at: "2026-11-10T10:00:00Z", url: "https://github.com/acme/shop/pull/20" };
  const a = add(db, entry({ ticket: "SHOP-5", title: "Fix the coupon rounding" }, { sources: [pr], learnings: [] }));
  const b = add(db, entry({ ticket: "SHOP-6", title: "Show the coupon code in the summary" }, { sources: [pr], learnings: [] }));
  assert.notEqual(a.task_id, b.task_id);
  assert.equal(get(db, "SELECT count(*) AS n FROM sources").n, 1, "one source row");
  assert.equal(get(db, "SELECT count(*) AS n FROM task_sources").n, 2);
  // the first task keeps its source: links are added, never moved
  assert.deepEqual(queries.task(db, a.task_id)!.sources.map((s: any) => [s.ref, s.tasks.map((x: any) => x.ticket)]), [["20", ["SHOP-6"]]]);
  assert.deepEqual(queries.task(db, b.task_id)!.related.map((x: any) => x.ticket), ["SHOP-5"]);
  assert.equal(add(db, entry({ ticket: "SHOP-6", title: "Show the coupon code in the summary" }, { sources: [pr], learnings: [] })).action, "unchanged");
  // a source already in a task joins another existing task: that is an update
  const c = add(db, entry({ ticket: "SHOP-7", title: "Unrelated" }, { sources: [{ repo: "acme/shop", kind: "pr", ref: "21" }], learnings: [] }));
  assert.equal(add(db, entry({ ticket: "SHOP-7", title: "Unrelated" }, { sources: [{ repo: "acme/shop", kind: "pr", ref: "21" }, pr], learnings: [] })).action, "updated");
  assert.equal(queries.task(db, c.task_id)!.last_at, "2026-11-10T10:00:00Z");
  const hit = search(db, "coupon rounding").find((r) => r.type === "task")!;
  assert.deepEqual(hit.sources.map((s) => [s.ref, s.tasks.map((x) => x.ticket).sort()]), [["20", ["SHOP-6", "SHOP-7"]]]);
  const md = toMarkdown(report(db, new Date("2026-01-01")));
  assert.match(md, /SHOP-5: Fix the coupon rounding .*\[acme\/shop#20; same source as SHOP-6, SHOP-7\]/);
});

test("learning edit fixes a wrong title, keywords and technologies; search follows; delete removes it", () => {
  const db = memoryDb();
  const r = add(db, entry());
  const id = r.learnings[0];
  assert.equal(search(db, "shipping discounts apply").filter((x) => x.type === "learning").length, 1);
  const e = editLearning(db, id, { title: "Shipping promotions run after tax", keywords: ["promo order", "tax first"], add_techs: ["Brand New Tool"], remove_techs: ["SFCC"] });
  assert.deepEqual(e.changed, ["title", "keywords", "technologies"]);
  assert.deepEqual(e.new_technologies, ["Brand New Tool"]);
  const l = get(db, "SELECT * FROM learnings WHERE id = ?", [id]);
  assert.equal(l.title, "Shipping promotions run after tax");
  assert.equal(l.keywords, "promo order, tax first");
  assert.equal(l.techs, "Brand New Tool");
  assert.equal(search(db, "promo order").filter((x) => x.type === "learning").length, 1, "new keywords are searchable");
  assert.equal(search(db, "calculate hook").filter((x) => x.type === "learning").length, 1, "the body is unchanged");
  assert.ok(!search(db, "Demandware").some((x) => x.type === "learning"), "a removed technology is no longer indexed");
  assert.equal(editLearning(db, id, { add_keywords: ["tax first"] }).action, "unchanged");
  assert.throws(() => editLearning(db, id, { title: "abc" }), /at least 5/);
  assert.throws(() => editLearning(db, id, { remove_techs: ["Nope"] }), /unknown technology/);
  // `devlog add` with the old title now adds a second learning: edit is the way to fix titles
  assert.equal(deleteLearning(db, id).title, "Shipping promotions run after tax");
  assert.equal(search(db, "promo order").length, 0);
  assert.equal(get(db, "SELECT count(*) AS n FROM learning_tech").n, 0);
  assert.throws(() => deleteLearning(db, id), /not found/);
});

test("task edit changes text, removes keywords and technologies; unused technologies are listed and deletable", () => {
  const db = memoryDb();
  const r = add(db, entry({ keywords: ["mini cart", "totals"] }, { learnings: [] }));
  const e = editTask(db, r.task_id, { summary: "The cart total now includes shipping promotions everywhere.", remove_keywords: ["TOTALS"], add_keywords: ["subtotal"], remove_techs: ["Node"] });
  assert.deepEqual(e.changed, ["summary", "keywords", "technologies"]);
  const t = queries.task(db, r.task_id)!;
  assert.deepEqual(t.keywords, ["mini cart", "subtotal"]);
  assert.deepEqual(t.techs.map((x: any) => x.name), ["Salesforce Commerce Cloud"]);
  assert.equal(t.techs.length, 1);
  assert.equal(search(db, "everywhere").length, 1);
  assert.equal(search(db, "totals").length, 0);
  assert.equal(search(db, "node").length, 0, "removed technology leaves the index");
  const unused = listTechs(db).filter((x) => !x.tasks && !x.learnings).map((x) => x.name);
  assert.deepEqual(unused, ["Node.js"]);
  assert.throws(() => deleteTech(db, "SFCC"), /still linked to 1 task/);
  assert.deepEqual(deleteTech(db, "node"), { deleted: "Node.js", aliases: 2 });
  assert.equal(get(db, "SELECT count(*) AS n FROM tech_aliases WHERE alias = 'Node.js'").n, 0);
  assert.throws(() => editTask(db, r.task_id, { title: "x" }), EditError);
  assert.throws(() => editTask(db, 999, { title: "Something" }), /not found/);
});

/** gh fake: two repos with one merged PR each since the start of the year. */
function gh(repos = ["acme/shop", "newco/tool"]): Gh {
  return (args) => {
    const cmd = args.join(" ");
    if (cmd.startsWith("api -X GET search/issues")) return { total_count: repos.length, items: repos.map((r) => ({ repository_url: `https://api.github.com/repos/${r}` })) };
    if (cmd.startsWith("api -X GET search/commits")) return { total_count: 0, items: [] };
    const m = cmd.match(/^pr list -R (\S+)/);
    if (m) return [{ number: m[1].length, title: `Work in ${m[1]}`, url: "u", mergedAt: "2026-11-09T00:00:00Z", baseRefName: "main", additions: 1, deletions: 1 }];
    if (cmd.includes("/branches")) return [];
    throw new Error(`unexpected gh call: ${cmd}`);
  };
}

test("repository approval: new repos are collected but hidden from the queue until kept or excluded", () => {
  const db = memoryDb();
  const cfg = { ...defaultConfig(), github_user: "jdoe" };
  add(db, entry({ repo: "acme/shop" }, { sources: [{ repo: "acme/shop", kind: "pr", ref: "1" }] })); // acme/shop is known
  const result = collect(gh(), db, cfg, new Date("2026-01-01"));
  assert.deepEqual(result.awaiting_approval, [{ name: "newco/tool", prs: 1, commits: 0 }]);
  assert.deepEqual(queue(db).map((s) => s.repo), ["acme/shop"]);
  assert.deepEqual(queueCounts(db), { pending: 1, awaiting_approval: 1, done: 1, skipped: 0 });
  assert.deepEqual(awaitingApproval(db).map((r) => [r.name, r.prs]), [["newco/tool", 1]]);
  assert.match(toMarkdown(report(db, new Date("2026-01-01"))), /## New repositories awaiting approval\n\n- newco\/tool: 1 PR\(s\), 0 commit\(s\) queued/);

  // keep: its sources reach the agent
  const kept = approveRepo(db, cfg, "NEWCO/tool");
  assert.equal(kept.repo, "newco/tool");
  assert.equal(kept.config_changed, false);
  assert.equal(queue(db).length, 2);
  assert.deepEqual(awaitingApproval(db), []);
  // collecting again never asks twice
  collect(gh(), db, cfg, new Date("2026-01-01"));
  assert.deepEqual(awaitingApproval(db), []);

  // exclude: config exclusion, queued sources skipped with a note, not collected any more
  const ex = excludeRepo(db, cfg, "newco/tool");
  assert.deepEqual(ex.config.exclude_repos, ["newco/tool"]);
  assert.equal(ex.skipped, 1);
  assert.match(get(db, "SELECT note FROM sources WHERE repo = 'newco/tool'").note, /excluded/);
  assert.equal(collect(gh(), db, ex.config, new Date("2026-01-01")).repos, 1);
  // approving a repo excluded by an owner-wide rule adds it to include_repos
  const owner = { ...ex.config, exclude_repos: [], exclude_owners: ["newco"] };
  const back = approveRepo(db, owner, "newco/tool");
  assert.deepEqual(back.config.include_repos, ["newco/tool"]);
  assert.throws(() => approveRepo(db, cfg, "nobody/never-seen"), /unknown repository/);
});

test("the config's manual choices are applied to the repos' state", () => {
  const db = memoryDb();
  const cfg = { ...defaultConfig(), github_user: "jdoe", include_repos: ["solo/manual"] };
  collect(gh(["newco/tool", "oss/lib"]), db, cfg, new Date("2026-01-01"));
  assert.deepEqual(Object.fromEntries(listRepos(db).map((r) => [r.name, r.state])), { "solo/manual": "approved", "newco/tool": "pending-approval", "oss/lib": "pending-approval" });
  // the owner excludes oss/* in Settings: the repo becomes excluded and its queue is skipped
  syncRepos(db, { ...cfg, exclude_owners: ["oss"] });
  assert.equal(get(db, "SELECT state FROM repos WHERE name = 'oss/lib'").state, "excluded");
  assert.equal(get(db, "SELECT state FROM sources WHERE repo = 'oss/lib'").state, "skipped");
  // and removes the exclusion again: approved
  syncRepos(db, cfg);
  assert.equal(get(db, "SELECT state FROM repos WHERE name = 'oss/lib'").state, "approved");
});

test("CLI: task edit, learning edit/delete, repos review/approve/exclude, tech review lists unused", async () => {
  const dir = tmp();
  const dbPath = join(dir, "cli.db");
  const cfgPath = join(dir, "config.toml");
  saveConfig({ ...defaultConfig(), github_user: "jdoe", setup_done: true }, cfgPath);
  const env = process.env.DEVLOG_CONFIG;
  process.env.DEVLOG_CONFIG = cfgPath;
  const logs: string[] = [];
  const log = console.log;
  const error = console.error;
  console.log = (s: string) => logs.push(String(s));
  console.error = () => {};
  const run = async (...args: string[]) => {
    logs.length = 0;
    const code = await main([...args, "--db", dbPath, "--json"]);
    return { code, out: logs.length ? JSON.parse(logs.join("\n")) : null };
  };
  try {
    const db = connect(dbPath);
    const r = add(db, entry());
    db.prepare("INSERT INTO repos(name, state) VALUES ('newco/tool', 'pending-approval')").run();
    db.prepare("INSERT INTO sources(repo, kind, ref) VALUES ('newco/tool', 'pr', '3')").run();
    db.close();
    const edit = await run("task", "edit", String(r.task_id), "--remove-tech", "Node", "--add-keyword", "a, b", "--title", "Fix the cart total for good");
    assert.equal(edit.code, 0);
    assert.deepEqual(edit.out.changed, ["title", "keywords", "technologies"]);
    assert.equal((await run("task", "edit", String(r.task_id))).code, 2, "nothing to change is a usage error");
    assert.equal((await run("task", "edit", String(r.task_id), "--title", "x")).code, 2, "validation errors exit 2");
    const review = await run("tech", "review");
    assert.deepEqual(review.out.unused.map((x: any) => x.name), ["Node.js"]);
    assert.equal((await run("tech", "delete", "Node.js")).code, 0);
    const lid = String(r.learnings[0]);
    assert.equal((await run("learning", "edit", lid, "--title", "Shipping promotions run after tax")).out.action, "updated");
    const shown = await run("show", String(r.task_id));
    assert.equal(shown.out.learnings[0].title, "Shipping promotions run after tax");
    assert.equal((await run("learning", "delete", lid)).code, 0);
    assert.equal((await run("queue")).out.counts.awaiting_approval, 1);
    assert.deepEqual((await run("repos", "review")).out.repos.map((x: any) => x.name), ["newco/tool"]);
    assert.equal((await run("repos", "exclude", "newco/tool")).out.skipped, 1);
    assert.deepEqual(loadConfig(cfgPath).exclude_repos, ["newco/tool"]);
    assert.equal((await run("repos", "approve", "nobody/none")).code, 2);
    assert.deepEqual((await run("task", "split")).out.candidates, []);
  } finally {
    console.log = log;
    console.error = error;
    if (env === undefined) delete process.env.DEVLOG_CONFIG;
    else process.env.DEVLOG_CONFIG = env;
  }
  assert.ok(existsSync(dbPath));
});

test("a 0.1.0 database migrates through the CLI too (devlog migrate)", async () => {
  const dir = tmp();
  const path = join(dir, "old.db");
  v010Database(path);
  const before = new DatabaseSync(path);
  assert.equal(Number((before.prepare("PRAGMA user_version").get() as any).user_version), 1);
  before.close();
  const db = connect(path, { migrateNow: false });
  const r = migrate(db, path);
  assert.deepEqual(r.applied, migrations().filter((m) => m.version > 1).map((m) => m.name));
  assert.equal(r.applied[0], "0002_task_sources_repos.sql");
  assert.ok(r.backup && existsSync(r.backup));
  db.close();
});
