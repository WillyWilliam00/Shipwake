// "Not a technology": devlog tech ignore|unignore, devlog add dropping ignored names, the web endpoints.
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { main } from "../src/cli.ts";
import { defaultConfig, saveConfig } from "../src/config.ts";
import { all, get, migrations, transaction } from "../src/db.ts";
import { editLearning, editTask, EditError } from "../src/edit.ts";
import { add } from "../src/entries.ts";
import { search } from "../src/search.ts";
import { App, handler } from "../src/server.ts";
import { ignoreTech, isIgnored, listIgnored, listTechs, lookup, merge, TechError, unignoreTech } from "../src/techs.ts";
import { entry, memoryDb, tempDir } from "./helpers.ts";

/** A task and a learning both tagged with an invented "Account Manager" service (aka "AcctMgr"). */
function withAccountManager() {
  const db = memoryDb();
  add(db, entry({}, {
    technologies: [{ name: "Account Manager", kind: "service" }, { name: "Node", kind: "platform" }, { name: "Login Widget", kind: "library", parent: "Account Manager" }],
    learnings: [{ title: "Session cookies expire with the login", body: "The account session cookie is renewed at login only, so a long checkout must refresh it explicitly.", technologies: ["Account Manager"] }],
  }));
  add(db, entry({ ticket: "SHOP-2" }, { sources: [{ repo: "acme/shop", kind: "pr", ref: "11" }], technologies: [{ name: "AcctMgr" }] }));
  transaction(db, () => merge(db, "AcctMgr", "Account Manager")); // merged earlier: "AcctMgr" is an alias now
  return db;
}

test("the ignore list is a migration", () => {
  assert.ok(migrations().some((m) => m.name.includes("ignored_techs")));
});

test("ignore unlinks the technology from every task and learning, deletes it, and remembers all its names", () => {
  const db = withAccountManager();
  const r = transaction(db, () => ignoreTech(db, "account manager"));
  assert.deepEqual(r, { ignored: "Account Manager", names: ["Account Manager", "AcctMgr"], tasks: 2, learnings: 1 });
  assert.equal(lookup(db, "Account Manager"), undefined);
  assert.equal(lookup(db, "AcctMgr"), undefined);
  assert.ok(isIgnored(db, "acctmgr") && isIgnored(db, "ACCOUNT-MANAGER"));
  // denormalized text (indexed by search) follows; children lose their parent; other technologies stay
  assert.deepEqual(all(db, "SELECT techs FROM tasks ORDER BY id").map((x) => x.techs), ["Login Widget, Node.js", "Salesforce Commerce Cloud"]);
  assert.equal(get(db, "SELECT techs FROM learnings WHERE id = 1").techs, "");
  assert.equal(listTechs(db).find((x) => x.name === "Login Widget")?.parent, null);
  assert.equal(search(db, "AcctMgr").length, 0);
  assert.deepEqual(listIgnored(db).map((x) => [x.name, x.aliases]), [["Account Manager", ["AcctMgr"]]]);
});

test("devlog add drops ignored names (also as parent or in learnings) and reports them", () => {
  const db = withAccountManager();
  transaction(db, () => ignoreTech(db, "Account Manager"));
  const r = add(db, entry({ ticket: "SHOP-3" }, {
    sources: [{ repo: "acme/shop", kind: "pr", ref: "12" }],
    technologies: [{ name: "acctmgr", kind: "service" }, { name: "Login Widget", parent: "Account Manager" }],
    learnings: [{ title: "Another learning here", body: "A learning that names an ignored technology among its technologies.", technologies: ["Account Manager", "Node"] }],
  }));
  assert.deepEqual(r.ignored_technologies.sort(), ["Account Manager", "acctmgr"]);
  assert.equal(lookup(db, "Account Manager"), undefined);
  const techs = all(db, "SELECT t.name FROM task_tech x JOIN technologies t ON t.id = x.tech_id WHERE x.task_id = ? ORDER BY t.name", [r.task_id]).map((x) => x.name);
  assert.deepEqual(techs, ["Login Widget", "Node.js"]);
  assert.deepEqual(add(db, entry()).ignored_technologies, [], "nothing to report when nothing was dropped");
});

test("edits refuse an ignored name; unignore restores the whole group", () => {
  const db = withAccountManager();
  transaction(db, () => ignoreTech(db, "Account Manager"));
  assert.throws(() => editTask(db, 1, { add_techs: ["AcctMgr"] }), (e: Error) => e instanceof TechError || e instanceof EditError);
  assert.throws(() => editLearning(db, 1, { add_techs: ["Account Manager"] }), /not a technology/);
  assert.deepEqual(transaction(db, () => unignoreTech(db, "acctmgr")), { unignored: "Account Manager", names: ["Account Manager", "AcctMgr"] });
  assert.equal(isIgnored(db, "Account Manager"), false);
  assert.throws(() => unignoreTech(db, "Account Manager"), /not ignored/);
  // a later entry may create it again
  add(db, entry({ ticket: "SHOP-9" }, { sources: [{ repo: "acme/shop", kind: "pr", ref: "19" }], technologies: [{ name: "Account Manager" }] }));
  assert.ok(lookup(db, "Account Manager"));
});

test("a name devlog does not know yet can be ignored in advance", () => {
  const db = memoryDb();
  assert.deepEqual(transaction(db, () => ignoreTech(db, "Quarterly Report")), { ignored: "Quarterly Report", names: ["Quarterly Report"], tasks: 0, learnings: 0 });
  assert.deepEqual(add(db, entry({}, { technologies: [{ name: "quarterly-report" }] })).ignored_technologies, ["quarterly-report"]);
  assert.throws(() => ignoreTech(db, " .. "), TechError);
});

test("devlog tech ignore|unignore and tech list --ignored", async () => {
  const dir = tempDir("devlog-ign-");
  const db = join(dir, "x.db");
  const quiet = console.log;
  const lines: string[] = [];
  console.log = (s: string) => void lines.push(s);
  try {
    assert.equal(await main(["--db", db, "tech", "ignore", "Account", "Manager", "--json"]), 0);
    assert.equal(JSON.parse(lines.pop()!).ignored, "Account Manager");
    assert.equal(await main(["--db", db, "tech", "list", "--ignored", "--json"]), 0);
    assert.deepEqual(JSON.parse(lines.pop()!).ignored.map((x: any) => x.name), ["Account Manager"]);
    assert.equal(await main(["--db", db, "tech", "unignore", "--json"]), 2);
    lines.pop();
    assert.equal(await main(["--db", db, "tech", "unignore", "Account Manager", "--json"]), 0);
    assert.equal(await main(["--db", db, "tech", "unignore", "Account Manager", "--json"]), 1);
  } finally {
    console.log = quiet;
  }
});

let server: Server;
let base: string;
let app: App;
before(async () => {
  const dir = tempDir("devlog-ign-web-");
  const cfgFile = join(dir, "config.toml");
  saveConfig({ ...defaultConfig(), setup_done: true }, cfgFile);
  app = new App({ dbFile: join(dir, "web.db"), cfgFile });
  add(app.db, entry({}, { technologies: [{ name: "Account Manager", kind: "service" }] }));
  server = createServer(handler(app));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server.close(); app.db.close(); });

test("web: the owner marks a technology as not one, sees it in the ignored list and undoes it; readers cannot", async () => {
  const post = (path: string, body: unknown) => fetch(`${base}/api/${path}`, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  const id = lookup(app.db, "Account Manager")!.id;
  const detail: any = await (await fetch(`${base}/api/tech/${id}?year=1999`)).json();
  assert.deepEqual(detail.counts, { tasks: 1, learnings: 0 }, "counts ignore the year filter");
  const original = app.role.bind(app);
  app.role = () => ["reader", { login: "friend@example.com" }];
  try {
    assert.equal((await post("tech/ignore", { name: "Account Manager" })).status, 403);
    assert.equal((await fetch(`${base}/api/ignored`)).status, 403);
  } finally {
    app.role = original;
  }
  const r: any = await (await post("tech/ignore", { name: "Account Manager" })).json();
  assert.equal(r.tasks, 1);
  const list: any = await (await fetch(`${base}/api/ignored`)).json();
  assert.deepEqual(list.ignored.map((x: any) => x.name), ["Account Manager"]);
  assert.equal((await post("tech/unignore", { name: "Account Manager" })).status, 200);
  assert.equal((await post("tech/unignore", { name: "Account Manager" })).status, 400);
});
