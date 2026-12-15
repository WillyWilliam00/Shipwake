import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { defaultConfig, loadConfig, saveConfig } from "../src/config.ts";
import { connect, get, migrate, migrations, schemaVersion } from "../src/db.ts";
import { parseToml } from "../src/toml.ts";
import { changelogSince, compareVersions } from "../src/updates.ts";
import { buildDemo } from "../src/demo.ts";
import { report, toMarkdown } from "../src/report.ts";
import { add } from "../src/entries.ts";
import { entry, tempDir } from "./helpers.ts";

test("config round-trips through TOML", () => {
  const path = join(tempDir("devlog-"), "config.toml");
  const cfg = { ...defaultConfig(), github_user: "jdoe", exclude_repos: ['acme/"quoted"-*', "a\\b"], others: "none" as const };
  saveConfig(cfg, path);
  assert.deepEqual(loadConfig(path), cfg);
  assert.deepEqual(parseToml('a = 1 # c\n[[t]]\nname = "x # not a comment"\naliases = ["p", "q"]\n'), { a: 1, t: [{ name: "x # not a comment", aliases: ["p", "q"] }] });
});

test("migrations run once and are recorded in user_version", () => {
  const path = join(tempDir("devlog-"), "x.db");
  const db = connect(path);
  assert.equal(schemaVersion(db), migrations().at(-1)!.version);
  assert.deepEqual(migrate(db, path).applied, []);
  db.close();
  assert.equal(schemaVersion(connect(path)), migrations().at(-1)!.version);
});

test("versions and release notes", () => {
  assert.ok(compareVersions("0.10.0", "0.9.9") > 0);
  assert.equal(compareVersions("v1.2.3", "1.2.3"), 0);
  const changelog = "# Changelog\n\n## [0.3.0](https://x) (2026-12-20)\n\n### Features\n\n* c\n\n## [0.2.0](https://x) (2026-12-18)\n\n* b\n\n## 0.1.0 (2026-12-15)\n\n* a\n";
  assert.deepEqual(changelogSince(changelog, "0.1.0").map((c) => c.version), ["0.3.0", "0.2.0"]);
  assert.match(changelogSince(changelog, "0.2.0")[0].notes, /Features/);
});

test("the demo database builds and the report is deterministic", () => {
  const path = join(tempDir("devlog-"), "demo.db");
  const { tasks } = buildDemo(path);
  assert.ok(tasks >= 10);
  const db = connect(path);
  assert.ok(get(db, "SELECT count(*) AS n FROM learnings").n >= 5);
  const since = new Date(Date.now() - 86400_000);
  assert.equal(toMarkdown(report(db, since)), toMarkdown(report(db, since)));
  assert.match(toMarkdown(report(db, since)), /^# devlog report since/);
});

test("package.json is the single source of the version", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
});

test("--json output larger than a pipe buffer reaches a pipe in full", () => {
  const path = join(tempDir("devlog-"), "demo.db");
  buildDemo(path);
  const db = connect(path);
  for (let i = 0; i < 60; i++) {
    add(db, entry({ ticket: `BIG-${i}`, summary: `Invented filler task ${i}. `.repeat(80) }, { sources: [{ repo: "acme/shop", kind: "pr", ref: String(1000 + i), merged_at: new Date().toISOString() }] }));
  }
  db.close();
  const p = spawnSync(join(import.meta.dirname, "..", "devlog"), ["--db", path, "report", "--since", "1y", "--json"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  assert.equal(p.status, 0, p.stderr);
  assert.ok(p.stdout.length > 65536, `only ${p.stdout.length} bytes`);
  assert.doesNotThrow(() => JSON.parse(p.stdout));
});

test("every web UI module parses (the UI has no build step that would catch a syntax error)", () => {
  const web = join(import.meta.dirname, "..", "web");
  const files = [...readdirSync(web), ...readdirSync(join(web, "i18n")).map((f) => join("i18n", f))].filter((f) => f.endsWith(".js"));
  assert.ok(files.length > 5);
  for (const f of files) {
    const p = spawnSync(process.execPath, ["--check", "--input-type=module"], { input: readFileSync(join(web, f)), encoding: "utf8" });
    assert.equal(p.status, 0, `${f}: ${p.stderr}`);
  }
});
