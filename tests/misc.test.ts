import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { defaultConfig, loadConfig, saveConfig } from "../src/config.ts";
import { connect, get, migrate, migrations, schemaVersion } from "../src/db.ts";
import { parseToml } from "../src/toml.ts";
import { changelogSince, compareVersions } from "../src/updates.ts";
import { buildDemo } from "../src/demo.ts";
import { report, toMarkdown } from "../src/report.ts";

test("config round-trips through TOML", () => {
  const path = join(mkdtempSync(join(tmpdir(), "devlog-")), "config.toml");
  const cfg = { ...defaultConfig(), github_user: "jdoe", exclude_repos: ['acme/"quoted"-*', "a\\b"], others: "none" as const };
  saveConfig(cfg, path);
  assert.deepEqual(loadConfig(path), cfg);
  assert.deepEqual(parseToml('a = 1 # c\n[[t]]\nname = "x # not a comment"\naliases = ["p", "q"]\n'), { a: 1, t: [{ name: "x # not a comment", aliases: ["p", "q"] }] });
});

test("migrations run once and are recorded in user_version", () => {
  const path = join(mkdtempSync(join(tmpdir(), "devlog-")), "x.db");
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
  const path = join(mkdtempSync(join(tmpdir(), "devlog-")), "demo.db");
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
