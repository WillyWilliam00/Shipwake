// "Where from?": the tasks and learnings behind a technology, with their PRs and commits
// (query, GET /api/tech/:id/sources, devlog tech show, and the web UI wiring).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { defaultConfig, saveConfig } from "../src/config.ts";
import { connect } from "../src/db.ts";
import { add } from "../src/entries.ts";
import * as queries from "../src/queries.ts";
import { App, handler } from "../src/server.ts";
import { lookup, resolve } from "../src/techs.ts";
import { entry } from "./helpers.ts";

const root = join(import.meta.dirname, "..");
const dir = mkdtempSync(join(tmpdir(), "devlog-origins-"));
const dbFile = join(dir, "test.db");
let server: Server;
let base: string;
let app: App;

/** Two tasks with Vaul; one shares a PR with a third task, one has a learning tagged with it. */
function fill(db: ReturnType<typeof connect>) {
  add(db, entry({ ticket: "SHOP-1", title: "Bottom sheet for the cart" }, {
    sources: [
      { repo: "acme/shop", kind: "pr", ref: "10", merged_at: "2026-11-02T10:00:00Z", url: "https://github.com/acme/shop/pull/10", title: "Cart drawer" },
      { repo: "acme/shop", kind: "commit", ref: "a1b2c3d4e5f6a7b8", merged_at: "2026-11-03T10:00:00Z" },
    ],
    technologies: [{ name: "Vaul", kind: "library" }, { name: "Node", kind: "platform" }],
    learnings: [{ title: "Drawers need a snap point for the keyboard", body: "On phones the drawer jumps when the keyboard opens unless a snap point is set.", technologies: ["Vaul"] }],
  }));
  add(db, entry({ ticket: "SHOP-2", title: "Filters in a drawer" }, {
    sources: [{ repo: "acme/shop", kind: "pr", ref: "12", merged_at: "2026-11-10T10:00:00Z", url: "https://github.com/acme/shop/pull/12" }],
    technologies: [{ name: "vaul", kind: "library" }],
    learnings: [],
  }));
  add(db, entry({ ticket: "SHOP-3", title: "Unrelated" }, {
    sources: [{ repo: "acme/shop", kind: "pr", ref: "20", merged_at: "2026-11-11T10:00:00Z" }],
    technologies: [{ name: "Node" }], learnings: [],
  }));
  resolve(db, "Lonely Lib", "library"); // a technology nothing is tagged with
}

before(async () => {
  const cfgFile = join(dir, "config.toml");
  saveConfig({ ...defaultConfig(), owner_login: "owner@example.com", github_user: "jdoe", setup_done: true }, cfgFile);
  app = new App({ dbFile, cfgFile, hosts: new Set(["127.0.0.1"]) });
  fill(app.db);
  server = createServer(handler(app));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.close();
  app.db.close();
  rmSync(dir, { recursive: true, force: true });
});

test("techOrigins lists the tasks and learnings of a technology with their sources", () => {
  const vaul = lookup(app.db, "Vaul")!;
  const r = queries.techOrigins(app.db, vaul.id)!;
  assert.equal(r.name, "Vaul");
  assert.deepEqual(r.tasks.map((t: any) => t.ticket), ["SHOP-2", "SHOP-1"], "newest first, only tasks tagged with it");
  const first = r.tasks.find((t: any) => t.ticket === "SHOP-1");
  assert.deepEqual(first.sources.map((s: any) => [s.label, s.url]), [
    ["acme/shop#10", "https://github.com/acme/shop/pull/10"],
    // a source recorded without a URL still links to GitHub
    ["acme/shop@a1b2c3d", "https://github.com/acme/shop/commit/a1b2c3d4e5f6a7b8"],
  ]);
  assert.equal(r.learnings.length, 1);
  assert.equal(r.learnings[0].title, "Drawers need a snap point for the keyboard");
  assert.equal(r.learnings[0].ticket, "SHOP-1");
  assert.deepEqual(r.learnings[0].sources.map((s: any) => s.label), ["acme/shop#10", "acme/shop@a1b2c3d"]);
  const lonely = queries.techOrigins(app.db, lookup(app.db, "Lonely Lib")!.id)!;
  assert.deepEqual([lonely.tasks, lonely.learnings], [[], []]);
  assert.equal(queries.techOrigins(app.db, 9999), null);
});

test("GET /api/tech/:id/sources: owner and readers can read, unknown ids are 404", async () => {
  const id = lookup(app.db, "Vaul")!.id;
  const owner: any = await (await fetch(`${base}/api/tech/${id}/sources`)).json();
  assert.deepEqual(owner.tasks.map((t: any) => t.ticket), ["SHOP-2", "SHOP-1"]);
  assert.equal((await fetch(`${base}/api/tech/9999/sources`)).status, 404);
  const original = app.role.bind(app);
  try {
    app.role = () => ["reader", { login: "friend@example.com" }];
    const res = await fetch(`${base}/api/tech/${id}/sources`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), owner);
    app.role = () => ["none", { login: "stranger@example.com" }];
    assert.equal((await fetch(`${base}/api/tech/${id}/sources`)).status, 403, "same rule as the other read endpoints");
    assert.equal((await fetch(`${base}/api/tech/${id}`)).status, 403);
  } finally {
    app.role = original;
  }
});

test("devlog tech show NAME prints the same data, by any of its names", () => {
  const home = mkdtempSync(join(tmpdir(), "devlog-origins-home-"));
  const db = join(home, "cli.db");
  try {
    const conn = connect(db);
    fill(conn);
    conn.close();
    const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, "cfg"), XDG_DATA_HOME: join(home, "data"), DEVLOG_CONFIG: join(home, "config.toml") };
    const run = (...args: string[]) => spawnSync(join(root, "devlog"), ["--db", db, "tech", ...args], { encoding: "utf8", env });
    const json = run("show", "vaul", "--json");
    assert.equal(json.status, 0, json.stderr);
    const data = JSON.parse(json.stdout);
    assert.equal(data.name, "Vaul");
    assert.deepEqual(data.tasks.map((t: any) => t.ticket), ["SHOP-2", "SHOP-1"]);
    assert.equal(data.learnings[0].sources[0].url, "https://github.com/acme/shop/pull/10");
    const text = run("show", "Vaul");
    assert.equal(text.status, 0, text.stderr);
    assert.match(text.stdout, /Tasks \(2\):/);
    assert.match(text.stdout, /acme\/shop#10 {2}https:\/\/github\.com\/acme\/shop\/pull\/10/);
    assert.match(text.stdout, /Learnings \(1\):\n {2}\[learning \d+\] Drawers need a snap point/);
    assert.match(run("show", "Lonely Lib").stdout, /Unused/);
    assert.equal(run("show", "Nope").status, 1);
    assert.equal(run("show").status, 2);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("web UI: every technology listing has a Where from? button wired to the endpoint", () => {
  const web = (f: string) => readFileSync(join(root, "web", f), "utf8");
  const origins = web("origins.js");
  const views = web("views.js");
  const en = web("i18n/en.js");
  assert.match(origins, /api\(`tech\/\$\{tech\.id\}\/sources`/);
  assert.match(origins, /h\("dialog", \{[^}]*"aria-labelledby": "origins-title"/, "a named native <dialog>");
  assert.match(origins, /showModal\(\)/);
  assert.match(origins, /method: "dialog"/, "a Close button that needs no script");
  // the review cards, the table of all technologies and the technology page
  const techList = views.slice(views.indexOf("export async function techListView"), views.indexOf("function mergeDialog"));
  assert.match(techList, /fresh\.map\([\s\S]*t\("tech\.keep"\)[\s\S]*origins\.button\(x\),\s*notTechAction\(/, "review cards, next to Not a technology");
  assert.match(techList, /data\.technologies\.map\([\s\S]*origins\.button\(x\)/, "table rows");
  assert.match(techList, /origins\.el/);
  const techPage = views.slice(views.indexOf("export async function techView"), views.indexOf("export async function taskView"));
  assert.match(techPage, /origins\.button\(x\),\s*owner \? notTechAction\([\s\S]*origins\.el/, "for readers too, next to Not a technology for the owner");
  // every message the dialog uses exists in each bundled language
  const keys = new Set([...(origins + views).matchAll(/t\("((?:origins|tech\.col)\.[\w.]+)"/g)].map((m) => m[1]));
  assert.ok(keys.size >= 8);
  for (const key of keys) assert.match(en, new RegExp(`"${key.replaceAll(".", "\\.")}":`), key);
  for (const file of ["origins.js", "views.js"]) {
    const check = spawnSync(process.execPath, ["--check", join(root, "web", file)], { encoding: "utf8" });
    assert.equal(check.status, 0, check.stderr);
  }
});
