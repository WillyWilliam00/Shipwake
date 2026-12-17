import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, openDb } from "../db/client.ts";
import { repos, sources } from "../db/schema.ts";
import { buildDemo } from "../services/demo.ts";
import { add } from "../services/entries.ts";
import { defaultConfig, loadConfig, saveConfig } from "../system/config.ts";
import { entry, tempDir } from "../test-helpers.ts";
import { main } from "./main.ts";

let dir: string;
let dbFile: string;
let cfgFile: string;
let lines: string[];

beforeEach(() => {
  dir = tempDir("shipwake-cli-");
  dbFile = join(dir, "cli.db");
  cfgFile = join(dir, "config.toml");
  saveConfig({ ...defaultConfig(), github_user: "jdoe", setup_done: true }, cfgFile);
  vi.stubEnv("SHIPWAKE_CONFIG", cfgFile);
  lines = [];
  vi.spyOn(console, "log").mockImplementation((s: unknown) => void lines.push(String(s)));
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(process.stderr, "write").mockImplementation(() => true); // commander's usage errors
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** Run the CLI with --json against the test database; the parsed output and the exit code. */
async function cli(...args: string[]) {
  lines.length = 0;
  const code = await main([...args, "--db", dbFile, "--json"]);
  return {
    code,
    out: (lines.length ? JSON.parse(lines.join("\n")) : null) as Record<string, unknown> & { [k: string]: never },
  };
}

function seed() {
  const db = openDb(dbFile);
  const r = add(db, entry());
  db.insert(repos).values({ name: "newco/tool", state: "pending-approval" }).run();
  db.insert(sources).values({ repo: "newco/tool", kind: "pr", ref: "3" }).run();
  closeDb(db);
  return r;
}

describe("shipwake CLI", () => {
  it("records entries from a file and reports validation errors with exit 2", async () => {
    const file = join(dir, "entry.json");
    writeFileSync(
      file,
      JSON.stringify([
        entry(),
        entry({ ticket: "SHOP-2" }, { sources: [{ repo: "acme/shop", kind: "pr", ref: "2" }] }),
      ]),
    );
    const ok = await cli("add", file);
    expect(ok.code).toBe(0);
    expect((ok.out.results as { action: string }[]).map((r) => r.action)).toEqual(["created", "created"]);
    writeFileSync(file, JSON.stringify({ task: { repo: "x" }, sources: [] }));
    const bad = await cli("add", file);
    expect(bad.code).toBe(2);
    expect(bad.out).toMatchObject({ error: "entry 0 is invalid", added: [] });
    expect(bad.out.errors).toContain("$.task.repo: must be owner/name");
    writeFileSync(file, "{not json");
    expect((await cli("add", file)).code).toBe(2);
  });

  it("searches (exit 3 when nothing is found), shows a task and prints the schema", async () => {
    const r = seed();
    const found = await cli("search", "shipping", "discounts");
    expect(found.code).toBe(0);
    expect((found.out.results as { snippet: string }[])[0].snippet).toMatch(/\*\*shipping\*\*/i);
    expect((found.out.results as { technologies: string[] }[])[0].technologies).toEqual(["Salesforce Commerce Cloud"]);
    expect((await cli("search", "zebra")).code).toBe(3);
    const shown = await cli("show", String(r.task_id));
    expect(shown.out).toMatchObject({ ticket: "SHOP-1" });
    // one name for technologies everywhere: the entry, tech list and show
    expect((shown.out.technologies as { name: string }[]).map((x) => x.name)).toEqual([
      "Node.js",
      "Salesforce Commerce Cloud",
    ]);
    expect(shown.out).not.toHaveProperty("techs");
    expect((shown.out.learnings as Record<string, unknown>[])[0]).toHaveProperty("technologies");
    expect((await cli("show", "999")).code).toBe(1);
    expect((await cli("schema")).out).toMatchObject({ title: "Shipwake entry" });
  });

  it("edits tasks and learnings, lists unused technologies, decides on repositories", async () => {
    const r = seed();
    const edit = await cli(
      "task",
      "edit",
      String(r.task_id),
      "--remove-tech",
      "node.js",
      "--add-keyword",
      "a, b",
      "--title",
      "Fix the cart total for good",
    );
    expect(edit.code).toBe(0);
    expect(edit.out.changed).toEqual(["title", "keywords", "technologies"]);
    expect((await cli("task", "edit", String(r.task_id))).code).toBe(2);
    expect((await cli("task", "edit", String(r.task_id), "--title", "x")).code).toBe(2);
    expect((await cli("task", "edit", String(r.task_id), "--body", "nope")).code).toBe(2);
    expect(((await cli("tech", "review")).out.unused as { name: string }[]).map((x) => x.name)).toEqual(["Node.js"]);
    expect((await cli("tech", "delete", "Node.js")).code).toBe(0);
    const lid = String(r.learnings[0]);
    expect((await cli("learning", "edit", lid, "--title", "Shipping promotions run after tax")).out.action).toBe(
      "updated",
    );
    expect(((await cli("show", String(r.task_id))).out.learnings as { title: string }[])[0].title).toBe(
      "Shipping promotions run after tax",
    );
    expect((await cli("learnings", "delete", lid)).code).toBe(0);
    expect(((await cli("queue")).out.counts as { awaiting_approval: number }).awaiting_approval).toBe(1);
    expect(((await cli("repos", "review")).out.repos as { name: string }[]).map((x) => x.name)).toEqual(["newco/tool"]);
    expect((await cli("repos", "exclude", "newco/tool")).out.skipped).toBe(1);
    expect(loadConfig(cfgFile).exclude_repos).toEqual(["newco/tool"]);
    expect((await cli("repos", "approve", "nobody/none")).code).toBe(1);
    expect((await cli("repos", "approve", "not-a-repo")).code).toBe(2);
    expect((await cli("task", "split")).out.candidates).toEqual([]);
  });

  it('marks names "not a technology" and lists them', async () => {
    seed();
    expect((await cli("tech", "ignore", "Account", "Manager")).out.ignored).toBe("Account Manager");
    expect(((await cli("tech", "list", "--ignored")).out.ignored as { name: string }[]).map((x) => x.name)).toEqual([
      "Account Manager",
    ]);
    expect(((await cli("tech")).out.technologies as unknown[]).length).toBe(2);
    expect((await cli("tech", "unignore", "account-manager")).out.unignored).toBe("Account Manager");
    expect((await cli("tech", "unignore", "account-manager")).code).toBe(1);
    expect((await cli("tech", "merge", "Node")).code).toBe(2);
    expect((await cli("tech", "review", "Node", "--kind", "gizmo")).code).toBe(2);
    expect((await cli("tech", "show", "salesforce-commerce-cloud")).out).toMatchObject({
      name: "Salesforce Commerce Cloud",
    });
  });

  it("skips queued sources, writes the config with init and reports usage errors", async () => {
    seed();
    const db = openDb(dbFile);
    db.insert(sources)
      .values([
        { repo: "acme/shop", kind: "pr", ref: "77" },
        { repo: "acme/shop", kind: "pr", ref: "78" },
      ])
      .run();
    closeDb(db);
    const pending = (await cli("queue")).out.pending as { id: number }[];
    expect(pending).toHaveLength(2);
    expect((await cli("queue", "--skip", pending.map((p) => p.id).join(","), "--note", "bump")).out.skipped).toBe(2);
    const init = await cli(
      "init",
      "--github-user",
      "jane",
      "--exclude",
      "oss-org",
      "--exclude",
      "acme/legacy-*",
      "--include",
      "acme/manual",
      "--network",
      "local",
    );
    expect(init.code).toBe(0);
    expect(loadConfig(cfgFile)).toMatchObject({
      github_user: "jane",
      exclude_owners: ["oss-org"],
      exclude_repos: ["acme/legacy-*"],
      include_repos: ["acme/manual"],
      network: "local",
    });
    expect((await cli("init", "--github-user", "jane", "--include", "bad")).code).toBe(2);
    expect((await cli("init", "--github-user", "jane", "--network", "everywhere")).code).toBe(2);
    expect(await main(["nope"])).toBe(2);
    expect(await main(["--version"])).toBe(0);
    expect((await cli("migrate")).out).toMatchObject({ applied: [] });
    expect((await cli("report", "--since", "1y")).out).toMatchObject({
      tasks: [expect.objectContaining({ ticket: "SHOP-1" }) as unknown],
    });
  });
});

const CLI = join(import.meta.dirname, "main.ts");
const node = (args: string[], env: Record<string, string>) =>
  spawnSync(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", CLI, ...args], {
    env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

describe("shipwake CLI as a process", () => {
  it("installs, reports and uninstalls the skills in a temporary home, saving the options", () => {
    const home = tempDir("shipwake-home-");
    for (const d of [".claude", "bin"]) mkdirSync(join(home, d));
    const env = {
      PATH: `${join(home, "bin")}:/usr/bin:/bin`,
      HOME: home,
      XDG_CONFIG_HOME: join(home, ".config"),
      XDG_DATA_HOME: join(home, ".local", "share"),
    };
    expect(node(["skills", "install", "--agent", "nope", "--json"], env).status).toBe(2);
    const custom = join(home, "extra");
    const inst = node(["skills", "install", "--skills-dir", custom, "--json"], env);
    expect(inst.status, inst.stderr + inst.stdout).toBe(0);
    expect(readFileSync(join(home, ".config", "shipwake", "config.toml"), "utf8")).toContain(
      `skills_dirs = [ "${custom}" ]`,
    );
    const status = node(["skills", "status", "--json"], env);
    expect(status.status).toBe(0);
    expect((JSON.parse(status.stdout) as { targets: { kind: string }[] }).targets.map((x) => x.kind)).toEqual([
      "shared",
      "agent",
      "custom",
    ]);
    expect(node(["skills", "uninstall", "--json"], env).status).toBe(0);
    expect(node(["skills", "status", "--json"], env).status).toBe(3);
  });

  it("writes --json output larger than a pipe buffer in full", () => {
    const path = join(tempDir(), "demo.db");
    buildDemo(path);
    const db = openDb(path);
    for (let i = 0; i < 60; i++) {
      add(
        db,
        entry(
          { ticket: `BIG-${i}`, summary: `Invented filler task ${i}. `.repeat(80) },
          { sources: [{ repo: "acme/shop", kind: "pr", ref: String(1000 + i), merged_at: new Date().toISOString() }] },
        ),
      );
    }
    closeDb(db);
    const p = node(["--db", path, "report", "--since", "1y", "--json"], {
      PATH: process.env.PATH ?? "",
      SHIPWAKE_CONFIG: join(dir, "config.toml"),
    });
    expect(p.status, p.stderr).toBe(0);
    expect(p.stdout.length).toBeGreaterThan(65536);
    expect(() => JSON.parse(p.stdout) as unknown).not.toThrow();
  });
});
