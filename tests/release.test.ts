import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "../src/paths.ts";
import { compareTags, currentBranch, exactTag, latestTag, pinToLatestRelease, versionInfo } from "../src/release.ts";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "init.defaultBranch=main", ...args], { cwd, encoding: "utf8" }).trim();

/** A repo on main with commits tagged v0.2.0, v0.10.0 (higher, but older), v0.9.1 and an untagged tip. */
function repo(tags = ["v0.2.0", "v0.10.0", "v0.9.1", "not-a-release"]): string {
  const dir = mkdtempSync(join(tmpdir(), "devlog-git-"));
  git(dir, "init", "-q");
  tags.forEach((tag, i) => {
    writeFileSync(join(dir, "file.txt"), `version ${i}\n`);
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", `commit ${i}`);
    git(dir, "tag", tag);
  });
  writeFileSync(join(dir, "file.txt"), "unreleased\n");
  git(dir, "commit", "-q", "-am", "tip of main");
  return dir;
}

test("release tags are ordered by semver, not as strings", () => {
  assert.deepEqual(["v0.10.0", "v0.2.0", "v1.0.0", "v0.9.1"].sort(compareTags), ["v0.2.0", "v0.9.1", "v0.10.0", "v1.0.0"]);
  assert.equal(latestTag(repo()), "v0.10.0");
});

test("a fresh clone on a branch moves to the latest release tag", () => {
  const dir = repo();
  assert.equal(currentBranch(dir), "main");
  const result = pinToLatestRelease(dir, { fetch: false });
  assert.deepEqual(result, { action: "checked-out", tag: "v0.10.0" });
  assert.equal(currentBranch(dir), null);
  assert.equal(exactTag(dir), "v0.10.0");
  assert.equal(readFileSync(join(dir, "file.txt"), "utf8"), "version 1\n");
  // once on a tag, it never moves again by itself
  assert.deepEqual(pinToLatestRelease(dir, { fetch: false }), { action: "skipped", reason: "not-on-a-branch" });
});

test("local changes block the move and are left untouched", () => {
  const dir = repo();
  writeFileSync(join(dir, "file.txt"), "my edit\n");
  const result = pinToLatestRelease(dir, { fetch: false });
  assert.equal(result.action, "dirty");
  assert.match((result as { changes: string }).changes, /file\.txt/);
  assert.equal(currentBranch(dir), "main");
  assert.equal(readFileSync(join(dir, "file.txt"), "utf8"), "my edit\n");
});

test("untracked files do not block the move", () => {
  const dir = repo();
  writeFileSync(join(dir, "notes.txt"), "scratch\n");
  assert.equal(pinToLatestRelease(dir, { fetch: false }).action, "checked-out");
});

test("without any release tag the clone stays on its branch", () => {
  const dir = repo(["not-a-release"]);
  assert.equal(pinToLatestRelease(dir, { fetch: false }).action, "no-release");
  assert.equal(currentBranch(dir), "main");
});

test("a failed fetch is reported but local tags still work", () => {
  const dir = repo(); // no origin remote
  const result = pinToLatestRelease(dir, { fetch: true });
  assert.equal(result.action, "checked-out");
  assert.ok((result as { fetchError?: string }).fetchError);
});

test("version info says whether this is a release, a dev checkout or unreleased", () => {
  const dir = repo();
  assert.equal(versionInfo("release", dir, "0.10.0").label, "0.10.0 (unreleased, main)");
  assert.equal(versionInfo("dev", dir, "0.10.0").label, "0.10.0 (dev, main)");
  git(dir, "checkout", "-q", "v0.10.0");
  assert.deepEqual(versionInfo("release", dir, "0.10.0"), { version: "0.10.0", channel: "release", ref: "v0.10.0", release: true, label: "0.10.0 (release)" });
  const notGit = mkdtempSync(join(tmpdir(), "devlog-nogit-"));
  assert.equal(versionInfo("release", notGit, "1.0.0").label, "1.0.0 (unreleased)");
});

/** Clone this repository (committed HEAD), tag it, and run the real launcher without Tailscale on PATH. */
function startInClone(args: string[], tag: string | null) {
  const clone = mkdtempSync(join(tmpdir(), "devlog-clone-"));
  execFileSync("git", ["clone", "-q", ROOT, clone]);
  git(clone, "checkout", "-q", "-B", "main");
  if (tag) git(clone, "tag", tag);
  writeFileSync(join(clone, "README.md"), "untagged change on main\n");
  git(clone, "commit", "-q", "-am", "work after the release");
  const bin = mkdtempSync(join(tmpdir(), "devlog-bin-"));
  for (const tool of ["node", "git", "bash", "sort", "head", "grep", "dirname", "readlink"]) {
    const found = spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
    if (found) symlinkSync(found, join(bin, tool));
  }
  const home = join(clone, ".home");
  mkdirSync(home);
  const env = { PATH: bin, HOME: home, DEVLOG_CONFIG: join(home, "config.toml"), XDG_DATA_HOME: join(home, "data"), XDG_CONFIG_HOME: join(home, "cfg") };
  const run = spawnSync(join(clone, "devlog"), args, { cwd: clone, env, encoding: "utf8", timeout: 60_000 });
  const config = (() => { try { return readFileSync(env.DEVLOG_CONFIG, "utf8"); } catch { return ""; } })();
  return { clone, run, config, branch: currentBranch(clone), tag: exactTag(clone) };
}

test("./devlog start on a fresh clone switches to the latest release before setting up", () => {
  const r = startInClone(["start"], "v0.0.1");
  assert.match(r.run.stderr, /switched this clone to the latest release, v0\.0\.1/);
  assert.equal(r.branch, null);
  assert.equal(r.tag, "v0.0.1");
  assert.match(r.config, /channel = "release"/);
  // no Tailscale in this sandbox: the relaunched release stops there, with config already created
  assert.match(r.run.stderr, /Tailscale/);
});

test("./devlog start --dev never moves the clone", () => {
  const r = startInClone(["start", "--dev"], "v0.0.1");
  assert.equal(r.branch, "main");
  assert.match(r.config, /channel = "dev"/);
  assert.doesNotMatch(r.run.stderr, /switched/);
});

test("./devlog start without any release warns and stays on main", () => {
  const r = startInClone(["start"], null);
  assert.equal(r.branch, "main");
  assert.match(r.run.stderr, /unreleased development version/);
  assert.match(r.config, /channel = "release"/);
});

