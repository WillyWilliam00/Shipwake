import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import {
  apiErrorSchema,
  configSchema,
  ignoredListSchema,
  meSchema,
  recentSchema,
  repoListSchema,
  searchResponseSchema,
  setupSchema,
  taskDetailSchema,
  techDetailSchema,
  techListSchema,
  techOriginsSchema,
} from "@shipwake/shared";
import { testClient } from "hono/testing";
import { describe, expect, it, vi } from "vitest";
import { repos, sources } from "../db/schema.ts";
import type * as Gh from "../github/gh.ts";
import type * as Doctor from "../services/doctor.ts";
import type * as Link from "../system/link.ts";
import type * as Skills from "../system/skills.ts";
import { add } from "../services/entries.ts";
import { lookup } from "../services/techs.ts";
import { loadConfig } from "../system/config.ts";
import { resolveNetwork } from "../system/network.ts";
import { entry, tempDir, whois } from "../test-helpers.ts";
import { from, testState } from "./test-state.ts";
import { createApp } from "./app.ts";
import { createServerApp, serve } from "./serve.ts";

// GET /setup reports on this machine: gh, Tailscale, Node, coding agents, skill folders and the shipwake link. The real
// checks spawn processes (gh auth status, tailscale ip, agent detection) and can take seconds on a busy CI runner, so
// these tests answer with fixed, invented results instead.
vi.mock("../services/doctor.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof Doctor>()),
  requirements: vi.fn(() => [
    { id: "node", ok: true, detail: "Node.js 22.16.0", fix: null, needs: null, required: true },
    { id: "gh", ok: true, detail: "/usr/bin/gh", fix: null, needs: null, required: true },
    { id: "tailscale", ok: false, detail: "not running", fix: "sudo tailscale up", needs: "human", required: false },
  ]),
}));
vi.mock("../github/gh.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof Gh>()),
  ghAccounts: vi.fn(() => [{ login: "jdoe", active: true, state: "success" }]),
}));
vi.mock("../system/skills.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof Skills>()),
  skillsStatus: vi.fn(() => ({ ok: true, shared_dir: "~/.agents/skills", agents: [], targets: [], conflicts: [] })),
}));
vi.mock("../system/link.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof Link>()),
  linkStatus: vi.fn(() => ({
    path: "~/.local/bin/shipwake",
    linked: true,
    on_path: true,
    target: "~/shipwake/shipwake",
  })),
}));

/** The owner's API over a database with one recorded task. */
function setup(opts: Parameters<typeof testState>[0] = {}) {
  const state = testState({ network: "tailscale", whois, ...opts });
  add(state.db, entry());
  const app = createApp(state);
  return { state, app, owner: testClient(app), reader: testClient(app, from("100.64.0.2")) };
}

const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({
  method,
  body: JSON.stringify(body),
  headers: { "Content-Type": "application/json", ...headers },
});

describe("reading", () => {
  it("answers the home page, search, a task and technologies with the shared shapes", async () => {
    const { owner } = setup();
    const me = meSchema.parse(await (await owner.api.me.$get()).json());
    expect(me).toMatchObject({ role: "owner", network: "tailscale", github_user: "jdoe", stats: { tasks: 1 } });
    const recent = recentSchema.parse(
      await (await owner.api.tasks.recent.$get({ query: { weeks: "520", before: "2026-12-01" } })).json(),
    );
    expect(recent.weeks[0]?.repos[0]?.tasks[0]).toMatchObject({ ticket: "SHOP-1", learnings: 1 });
    const found = searchResponseSchema.parse(
      await (await owner.api.search.$get({ query: { q: "salesforce" } })).json(),
    );
    expect(found.results.length).toBeGreaterThan(0);
    const task = taskDetailSchema.parse(await (await owner.api.tasks[":id"].$get({ param: { id: "1" } })).json());
    expect(task.ticket).toBe("SHOP-1");
    const techs = techListSchema.parse(await (await owner.api.technologies.$get({ query: {} })).json());
    expect(techs.technologies.map((t) => t.name)).toEqual(["Salesforce Commerce Cloud", "Node.js"]);
    const id = String(techs.technologies[0].id);
    const detail = techDetailSchema.parse(
      await (await owner.api.technologies[":id"].$get({ param: { id }, query: { year: "1999" } })).json(),
    );
    expect(detail).toMatchObject({ counts: { tasks: 1, learnings: 1 }, tasks: [], year: 1999 });
    const origins = techOriginsSchema.parse(
      await (await owner.api.technologies[":id"].sources.$get({ param: { id } })).json(),
    );
    expect(origins.tasks[0].sources[0]).toMatchObject({
      label: "acme/shop#10",
      url: "https://github.com/acme/shop/pull/10",
    });
  });

  it("answers errors in one shape: validation, unknown ids, unknown routes", async () => {
    const { owner, app } = setup();
    const bad = await owner.api.tasks[":id"].$get({ param: { id: "abc" } });
    expect(bad.status).toBe(400);
    expect(apiErrorSchema.parse(await bad.json()).error).toMatchObject({
      code: "invalid",
      details: [expect.stringMatching(/^param\.id: /) as string],
    });
    const missing = await owner.api.tasks[":id"].$get({ param: { id: "999" } });
    expect(missing.status).toBe(404);
    expect(apiErrorSchema.parse(await missing.json()).error).toEqual({
      code: "not_found",
      message: "task 999 not found",
    });
    const unknown = await app.request("/api/nope");
    expect(unknown.status).toBe(404);
    expect(apiErrorSchema.parse(await unknown.json()).error.code).toBe("not_found");
  });
});

describe("roles", () => {
  it("lets readers read but not write or see the owner's screens", async () => {
    const { reader, app } = setup();
    expect((await reader.api.me.$get()).status).toBe(200);
    expect(meSchema.parse(await (await reader.api.me.$get()).json()).role).toBe("reader");
    expect((await reader.api.tasks.recent.$get({ query: {} })).status).toBe(200);
    expect((await reader.api.search.$get({ query: { q: "cart" } })).status).toBe(200);
    const forbidden = [
      await reader.api.setup.$get(),
      await reader.api.config.$get(),
      await reader.api.repos.$get(),
      await reader.api.technologies.ignored.$get(),
      await reader.api.technologies[":id"].merge.$post({ param: { id: "1" }, json: { into: "Node" } }),
      await reader.api.learnings[":id"].$patch({ param: { id: "1" }, json: { title: "Hijacked title here" } }),
      await reader.api.learnings[":id"].$delete({ param: { id: "1" } }),
      await reader.api.collect.$post({ json: {} }),
    ];
    expect(forbidden.map((r) => r.status)).toEqual(Array<number>(forbidden.length).fill(403));
    expect(apiErrorSchema.parse(await forbidden[0].json()).error.message).toBe("only the owner can do this");
    // a stranger whois cannot identify gets nothing
    expect((await app.request("/api/me", {}, from("100.64.9.9"))).status).toBe(403);
  });

  it("refuses other tailnet users entirely when others = none, and nobody but loopback in local mode", async () => {
    const dir = tempDir();
    const cfgFile = join(dir, "config.toml");
    writeFileSync(cfgFile, 'others = "none"\nowner_login = "owner@example.com"\n');
    const { app } = setup({ cfgFile });
    expect((await app.request("/api/me", {}, from("100.64.0.2"))).status).toBe(403);
    expect((await app.request("/api/me", {}, from("100.64.0.1"))).status).toBe(200);

    let asked = 0;
    const local = createApp(testState({ network: "local", whois: (ip) => (asked++, whois(ip)) }));
    expect((await local.request("/api/me", {}, from("100.64.0.2"))).status).toBe(403);
    expect((await local.request("/api/me", {}, from("::ffff:127.0.0.1"))).status).toBe(200);
    expect(asked).toBe(0);
  });

  it("refuses unknown Host headers (DNS rebinding)", async () => {
    const { app } = setup({ hosts: new Set(["127.0.0.1", "localhost", "devbox"]) });
    expect((await app.request("http://devbox:8790/api/me")).status).toBe(200);
    expect((await app.request("http://127.0.0.1:8790/api/me")).status).toBe(200);
    const evil = await app.request("http://evil.example/api/me");
    expect(evil.status).toBe(421);
    expect(apiErrorSchema.parse(await evil.json()).error.code).toBe("unknown_host");
  });

  it("needs writes to be same-origin and JSON (CSRF)", async () => {
    const { app } = setup();
    const id = 1;
    const form = await app.request(`/api/technologies/${id}/review`, {
      method: "POST",
      body: "name=x",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    expect(form.status).toBe(415);
    const cross = await app.request(
      `/api/technologies/${id}/review`,
      json("POST", {}, { Origin: "http://evil.example" }),
    );
    expect(cross.status).toBe(403);
    expect((await app.request(`/api/learnings/1`, { method: "DELETE", headers: { Origin: "null" } })).status).toBe(403);
    const same = await app.request(
      "http://localhost/api/technologies/1/review",
      json("POST", {}, { Origin: "http://localhost" }),
    );
    expect(await same.json()).toEqual({ reviewed: "Salesforce Commerce Cloud" });
  });
});

describe("the owner's writes", () => {
  it("edits and deletes learnings and tasks", async () => {
    const { owner, state } = setup();
    const id = String(add(state.db, entry()).learnings[0]);
    const patch = await owner.api.learnings[":id"].$patch({
      param: { id },
      json: {
        title: "Shipping promotions run after tax",
        keywords: ["promo order"],
        technologies: ["salesforce commerce cloud", "Brand New Tool"],
      },
    });
    expect((await patch.json()) as unknown).toMatchObject({
      changed: ["title", "keywords", "technologies"],
      new_technologies: ["Brand New Tool"],
    });
    const task = taskDetailSchema.parse(await (await owner.api.tasks[":id"].$get({ param: { id: "1" } })).json());
    expect(task.learnings[0].technologies.map((x) => x.name)).toEqual(["Brand New Tool", "Salesforce Commerce Cloud"]);
    const short = await owner.api.learnings[":id"].$patch({ param: { id }, json: { title: "abc" } });
    expect(short.status).toBe(400);
    expect(apiErrorSchema.parse(await short.json()).error.details).toEqual([
      "--title: must have at least 5 characters",
    ]);
    expect((await owner.api.learnings[":id"].$delete({ param: { id } })).status).toBe(200);
    expect((await owner.api.learnings[":id"].$delete({ param: { id } })).status).toBe(404);
    const edit = await owner.api.tasks[":id"].$patch({
      param: { id: "1" },
      json: { keywords: ["cart"], technologies: ["node.js"] },
    });
    expect((await edit.json()) as unknown).toMatchObject({ changed: ["keywords", "technologies"] });
  });

  it("reviews, merges, ignores and unignores technologies", async () => {
    const { owner, state } = setup();
    const node = String(lookup(state.db, "Node.js")!.id);
    const sfcc = lookup(state.db, "Salesforce Commerce Cloud")!.id;
    expect(
      (await owner.api.technologies[":id"].review.$post({ param: { id: node }, json: { kind: "platform" } })).status,
    ).toBe(200);
    expect(
      (await owner.api.technologies[":id"].review.$post({ param: { id: node }, json: { kind: "gizmo" as "tool" } }))
        .status,
    ).toBe(400);
    expect(
      (await owner.api.technologies[":id"].merge.$post({ param: { id: node }, json: { into: Number(node) } })).status,
    ).toBe(400);
    expect(
      (await owner.api.technologies[":id"].merge.$post({ param: { id: node }, json: { into: "nope" } })).status,
    ).toBe(404);
    const merged = await owner.api.technologies[":id"].merge.$post({ param: { id: node }, json: { into: sfcc } });
    expect(await merged.json()).toEqual({
      merged: "Node.js",
      into: "Salesforce Commerce Cloud",
      tasks: 1,
      learnings: 0,
    });
    const ignored = await owner.api.technologies.ignored.$post({ json: { name: "Salesforce Commerce Cloud" } });
    expect((await ignored.json()) as unknown).toMatchObject({
      ignored: "Salesforce Commerce Cloud",
      tasks: 1,
      learnings: 1,
    });
    const list = ignoredListSchema.parse(await (await owner.api.technologies.ignored.$get()).json());
    expect(list.ignored.map((x) => x.name)).toEqual(["Salesforce Commerce Cloud"]);
    const name = "Salesforce Commerce Cloud";
    expect((await owner.api.technologies.ignored[":name"].$delete({ param: { name } })).status).toBe(200);
    expect((await owner.api.technologies.ignored[":name"].$delete({ param: { name } })).status).toBe(404);
    const unused = lookup(state.db, "Brand")?.id;
    expect(unused).toBeUndefined();
  });

  it("decides on new repositories and saves the decision in the config", async () => {
    const { owner, state } = setup();
    state.db.insert(repos).values({ name: "newco/tool", state: "pending-approval" }).run();
    state.db.insert(sources).values({ repo: "newco/tool", kind: "pr", ref: "3" }).run();
    const list = repoListSchema.parse(await (await owner.api.repos.$get()).json());
    expect(list.repos.filter((r) => r.state === "pending-approval").map((r) => [r.name, r.prs, r.commits])).toEqual([
      ["newco/tool", 1, 0],
    ]);
    const ex = await owner.api.repos[":owner"][":name"].exclude.$post({ param: { owner: "newco", name: "tool" } });
    expect(await ex.json()).toEqual({ repo: "newco/tool", state: "excluded", skipped: 1, config_changed: true });
    expect(state.config().exclude_repos).toEqual(["newco/tool"]);
    const back = await owner.api.repos[":owner"][":name"].approve.$post({ param: { owner: "newco", name: "tool" } });
    expect(await back.json()).toMatchObject({ state: "approved", config_changed: true });
    expect(
      (await owner.api.repos[":owner"][":name"].approve.$post({ param: { owner: "no", name: "such" } })).status,
    ).toBe(404);
  });

  it("validates config changes and applies them to the repositories", async () => {
    const { owner, state } = setup();
    const patch = (body: object) => owner.api.config.$patch({ json: body });
    expect((await patch({ others: "everyone" })).status).toBe(400);
    expect((await patch({ branches: ["main", ""] })).status).toBe(400);
    expect((await patch({ password: "x" })).status).toBe(400);
    expect((await patch({ skills_dirs: ["relative/path"] })).status).toBe(400);
    const ok = configSchema.parse(
      await (await patch({ branches: ["main", "release"], exclude_owners: ["acme"] })).json(),
    );
    expect(ok.branches).toEqual(["main", "release"]);
    expect(loadConfig(join(tempDir(), "missing.toml")).branches).not.toEqual(ok.branches);
    expect(state.config().branches).toEqual(["main", "release"]);
    expect(repoListSchema.parse(await (await owner.api.repos.$get()).json()).repos).toEqual([
      expect.objectContaining({ name: "acme/shop", state: "excluded" }) as unknown,
    ]);
  });

  it("shows the setup page and starts one collection at a time", async () => {
    let release: (out: string) => void = () => {};
    const calls: string[][] = [];
    const runCli = (args: string[], onLine?: (line: string) => void) => {
      calls.push(args);
      onLine?.("  acme/shop: +1 PRs, +0 commits");
      return new Promise<string>((resolve) => (release = resolve));
    };
    const { owner, state } = setup({ runCli });
    const page = setupSchema.parse(await (await owner.api.setup.$get()).json());
    expect(page.config.github_user).toBe("jdoe");
    expect(page.requirements.map((c) => c.id)).toEqual(["node", "gh", "tailscale"]);
    expect(page.accounts).toEqual([{ login: "jdoe", active: true, state: "success" }]);
    const started = await owner.api.collect.$post({ json: { months: 3 } });
    expect(started.status).toBe(202);
    expect(state.job).toMatchObject({ running: true, current: "acme/shop", repos_done: 1 });
    expect((await owner.api.collect.$post({ json: {} })).status).toBe(409);
    const first = { days: 30, since: "2026-11-17", older_since: "2025-11-01" };
    release(
      JSON.stringify({
        since: "2026-09-17",
        first_collect: null,
        repos: 1,
        prs: 1,
        commits: 0,
        skipped: 0,
        pending: 1,
        awaiting_approval: [],
        errors: [],
      }),
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(state.job).toMatchObject({ running: false, result: { prs: 1 } });
    // without months: since the last collect (the last 30 days on the first), so no --since
    expect((await owner.api.collect.$post({ json: {} })).status).toBe(202);
    release(
      JSON.stringify({
        since: first.since,
        first_collect: first,
        repos: 0,
        prs: 0,
        commits: 0,
        skipped: 0,
        pending: 0,
        awaiting_approval: [],
        errors: [],
      }),
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(state.job.result?.first_collect).toEqual(first);
    expect(calls).toEqual([
      ["collect", "--since", "3m", "--json"],
      ["collect", "--json"],
    ]);
  });
});

describe("serving", () => {
  it("serves the built web UI with an SPA fallback, never files outside it", async () => {
    const web = tempDir("shipwake-web-");
    mkdirSync(join(web, "assets"));
    writeFileSync(join(web, "index.html"), "<main>Shipwake</main>");
    writeFileSync(join(web, "assets", "app.js"), "console.log(1)");
    const app = createServerApp(testState(), web);
    const js = await app.request("/assets/app.js");
    expect(js.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect(js.headers.get("cache-control")).toMatch(/immutable/);
    const page = await app.request("/tasks/1");
    expect(await page.text()).toBe("<main>Shipwake</main>");
    expect(page.headers.get("content-security-policy")).toMatch(/default-src 'self'/);
    expect((await app.request("/..%2F..%2Fpackage.json")).status).toBe(404);
    const api = await app.request("/api/unknown");
    expect(api.status).toBe(404);
    expect(api.headers.get("cache-control")).toBe("no-store");
    expect((await app.request("/api/health")).status).toBe(200);
  });

  it("listens on 127.0.0.1 alone in local mode, answers as the owner and stops cleanly", async () => {
    const port = await new Promise<number>((ok) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as AddressInfo).port;
        s.close(() => ok(p));
      });
    });
    const dir = tempDir();
    const running = await serve({
      dbFile: join(dir, "serve.db"),
      cfgFile: join(dir, "none.toml"),
      port,
      network: resolveNetwork("local"),
    });
    try {
      expect(running.urls).toEqual([`http://localhost:${port}/`]);
      expect(running.servers.map((s) => (s.address() as AddressInfo).address)).toEqual(["127.0.0.1"]);
      const me = meSchema.parse(await (await fetch(`http://127.0.0.1:${port}/api/me`)).json());
      expect(me).toMatchObject({ role: "owner", network: "local" });
    } finally {
      await running.stop();
    }
    expect(running.state.db.$client.isOpen).toBe(false);
    await expect(fetch(`http://127.0.0.1:${port}/api/me`)).rejects.toThrow();
  });
});
