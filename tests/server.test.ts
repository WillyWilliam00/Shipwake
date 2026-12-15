import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { saveConfig, defaultConfig } from "../src/config.ts";
import { add } from "../src/entries.ts";
import { App, handler, listen } from "../src/server.ts";
import { entry } from "./helpers.ts";

let server: Server;
let base: string;
let app: App;
const dir = mkdtempSync(join(tmpdir(), "devlog-test-"));

before(async () => {
  const cfgFile = join(dir, "config.toml");
  saveConfig({ ...defaultConfig(), owner_login: "owner@example.com", github_user: "jdoe", setup_done: true }, cfgFile);
  app = new App({ dbFile: join(dir, "test.db"), cfgFile, hosts: new Set(["127.0.0.1", "devbox"]) });
  add(app.db, entry());
  server = createServer(handler(app));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

test("reads work and return JSON", async () => {
  const me: any = await (await fetch(`${base}/api/me`)).json();
  assert.equal(me.role, "owner");
  const s: any = await (await fetch(`${base}/api/search?q=sfcc`)).json();
  assert.ok(s.results.length > 0);
  const task: any = await (await fetch(`${base}/api/task/1`)).json();
  assert.equal(task.ticket, "SHOP-1");
});

test("unknown Host headers are refused (DNS rebinding)", async () => {
  // fetch() cannot override Host, so use node:http directly
  const status = await new Promise<number>((ok, fail) => {
    request(`${base}/api/me`, { headers: { Host: "evil.example" } }, (res) => { res.resume(); ok(res.statusCode!); }).on("error", fail).end();
  });
  assert.equal(status, 421);
});

test("writes need JSON and a same-origin request", async () => {
  const form = await fetch(`${base}/api/tech/review`, { method: "POST", body: "name=x", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  assert.equal(form.status, 415);
  const cross = await fetch(`${base}/api/tech/review`, { method: "POST", body: "{}", headers: { "Content-Type": "application/json", Origin: "http://evil.example" } });
  assert.equal(cross.status, 403);
  const ok = await fetch(`${base}/api/tech/review`, { method: "POST", body: JSON.stringify({ name: "SFCC" }), headers: { "Content-Type": "application/json" } });
  assert.deepEqual(await ok.json(), { reviewed: "Salesforce Commerce Cloud" });
});

test("readers cannot use owner endpoints", async () => {
  const original = app.role.bind(app);
  app.role = () => ["reader", { login: "friend@example.com" }];
  try {
    assert.equal((await fetch(`${base}/api/home`)).status, 200);
    assert.equal((await fetch(`${base}/api/setup`)).status, 403);
    const res = await fetch(`${base}/api/tech/merge`, { method: "POST", body: JSON.stringify({ from: "a", into: "b" }), headers: { "Content-Type": "application/json" } });
    assert.equal(res.status, 403);
  } finally {
    app.role = original;
  }
});

test("config updates are validated", async () => {
  const put = (body: unknown) => fetch(`${base}/api/config`, { method: "PUT", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  assert.equal((await put({ others: "everyone" })).status, 400);
  assert.equal((await put({ branches: ["main", ""] })).status, 400);
  assert.equal((await put({ password: "x" })).status, 400);
  const ok: any = await (await put({ branches: ["main", "release"] })).json();
  assert.deepEqual(ok.config.branches, ["main", "release"]);
});

test("static files are served and paths cannot escape the web folder", async () => {
  assert.equal((await fetch(`${base}/static/app.js`)).headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal((await fetch(`${base}/static/..%2F..%2Fpackage.json`)).status, 404);
  const html = await fetch(`${base}/task/1`);
  assert.match(await html.text(), /<main id="main"/);
  assert.match(html.headers.get("content-security-policy")!, /default-src 'self'/);
});

test("stopping closes the listeners and the database", async () => {
  const other = new App({ dbFile: join(dir, "stop.db"), cfgFile: join(dir, "config.toml") });
  const { servers, stop } = await listen(other, ["127.0.0.1"], 0);
  const url = `http://127.0.0.1:${(servers[0].address() as AddressInfo).port}/api/me`;
  assert.equal((await fetch(url)).status, 200); // leaves a keep-alive connection open
  await stop();
  assert.equal(other.db.isOpen, false);
  await assert.rejects(fetch(url));
});

test("owner edits and deletes learnings and decides on new repositories; readers can do neither", async () => {
  const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  const task: any = await (await fetch(`${base}/api/task/1`)).json();
  const id = task.learnings[0].id;
  app.db.prepare("INSERT INTO repos(name, state) VALUES ('newco/tool', 'pending-approval')").run();
  app.db.prepare("INSERT INTO sources(repo, kind, ref) VALUES ('newco/tool', 'pr', '3')").run();
  const original = app.role.bind(app);
  app.role = () => ["reader", { login: "friend@example.com" }];
  try {
    assert.equal((await fetch(`${base}/api/repos`)).status, 403);
    assert.equal((await fetch(`${base}/api/learning/${id}`, json("PUT", { title: "Hijacked title here" }))).status, 403);
    assert.equal((await fetch(`${base}/api/learning/${id}`, json("DELETE", {}))).status, 403);
    assert.equal((await fetch(`${base}/api/repos/exclude`, json("POST", { name: "newco/tool" }))).status, 403);
  } finally {
    app.role = original;
  }
  const repos: any = await (await fetch(`${base}/api/repos`)).json();
  assert.deepEqual(repos.repos.filter((r: any) => r.state === "pending-approval").map((r: any) => [r.name, r.prs, r.commits]), [["newco/tool", 1, 0]]);
  const put = await fetch(`${base}/api/learning/${id}`, json("PUT", { title: "Shipping promotions run after tax", keywords: ["promo order"], techs: ["SFCC", "Brand New Tool"] }));
  const edited: any = await put.json();
  assert.deepEqual(edited.changed, ["title", "keywords", "technologies"]);
  const after: any = await (await fetch(`${base}/api/task/1`)).json();
  assert.deepEqual(after.learnings[0].techs.map((x: any) => x.name), ["Brand New Tool", "Salesforce Commerce Cloud"]);
  assert.equal((await fetch(`${base}/api/learning/${id}`, json("PUT", { title: "abc" }))).status, 400);
  assert.equal((await fetch(`${base}/api/learning/${id}`, { method: "DELETE" })).status, 415, "DELETE needs JSON like every write");
  assert.equal((await fetch(`${base}/api/learning/${id}`, { ...json("DELETE", {}), headers: { "Content-Type": "application/json", Origin: "http://evil.example" } })).status, 403);
  assert.equal((await fetch(`${base}/api/learning/${id}`, json("DELETE", {}))).status, 200);
  assert.equal((await fetch(`${base}/api/learning/${id}`, json("DELETE", {}))).status, 400);
  const ex: any = await (await fetch(`${base}/api/repos/exclude`, json("POST", { name: "newco/tool" }))).json();
  assert.equal(ex.skipped, 1);
  assert.equal(ex.config, undefined);
  assert.ok(app.config().exclude_repos.includes("newco/tool"));
});
