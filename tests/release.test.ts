import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { ROOT } from "../src/paths.ts";
import { compareTags, currentBranch, exactTag, latestTag, pinToLatestRelease, versionInfo } from "../src/release.ts";
import { tempDir } from "./helpers.ts";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "init.defaultBranch=main", ...args], { cwd, encoding: "utf8" }).trim();

/** A repo on main with commits tagged v0.2.0, v0.10.0 (higher, but older), v0.9.1 and an untagged tip. */
function repo(tags = ["v0.2.0", "v0.10.0", "v0.9.1", "not-a-release"]): string {
  const dir = tempDir("devlog-git-");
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
  const notGit = tempDir("devlog-nogit-");
  assert.equal(versionInfo("release", notGit, "1.0.0").label, "1.0.0 (unreleased)");
});

/** A port nothing listens on, so a started server never meets a real devlog on 8790. */
function freePort(): Promise<number> {
  return new Promise((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as AddressInfo).port; s.close(() => ok(p)); });
  });
}

/**
 * Clone this repository (committed HEAD), tag it, and run the real launcher without Tailscale on PATH.
 * Without Tailscale `start` serves in local-only mode: once it says it is running, it is stopped with SIGTERM.
 */
async function startInClone(args: string[], tag: string | null) {
  const clone = tempDir("devlog-clone-");
  execFileSync("git", ["clone", "-q", ROOT, clone]);
  git(clone, "checkout", "-q", "-B", "main");
  // this repository has real release tags: drop the inherited ones and point origin at an empty repository
  // (start fetches tags from origin), so the test alone decides which releases exist
  for (const t of git(clone, "tag", "--list").split("\n").filter(Boolean)) git(clone, "tag", "-d", t);
  const origin = tempDir("devlog-origin-");
  git(origin, "init", "-q", "--bare");
  git(clone, "remote", "set-url", "origin", origin);
  if (tag) git(clone, "tag", tag);
  writeFileSync(join(clone, "README.md"), "untagged change on main\n");
  git(clone, "commit", "-q", "-am", "work after the release");
  const bin = tempDir("devlog-bin-");
  for (const tool of ["node", "git", "bash", "sort", "head", "grep", "dirname", "readlink"]) {
    const found = spawnSync("bash", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
    if (found) symlinkSync(found, join(bin, tool));
  }
  const home = join(clone, ".home");
  mkdirSync(home);
  const env = { PATH: bin, HOME: home, DEVLOG_CONFIG: join(home, "config.toml"), XDG_DATA_HOME: join(home, "data"), XDG_CONFIG_HOME: join(home, "cfg") };
  const port = await freePort();
  const run = await new Promise<{ status: number | null; stdout: string; stderr: string }>((done) => {
    const child = spawn(join(clone, "devlog"), [...args, "--port", String(port)], { cwd: clone, env });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    let stopped = false;
    child.stdout.on("data", async (d) => {
      stdout += d;
      if (stopped || !/Press Ctrl\+C to stop/.test(stdout)) return;
      // once (a second signal means "stop now" and exits 1), and only once the server answers: on Node 22.16 a
      // SIGTERM sent the instant the banner arrived sometimes ended the run with status 1 (seen only in this test)
      stopped = true;
      for (let i = 0; i < 100; i++) {
        if (await fetch(`http://127.0.0.1:${port}/api/me`).then((r) => r.ok, () => false)) break;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      child.kill("SIGTERM");
    });
    child.stderr.on("data", (d) => (stderr += d));
    child.on("close", (status) => { clearTimeout(timer); done({ status, stdout, stderr }); });
  });
  const config = (() => { try { return readFileSync(env.DEVLOG_CONFIG, "utf8"); } catch { return ""; } })();
  return { clone, run, config, port, branch: currentBranch(clone), tag: exactTag(clone) };
}

test("./devlog start on a fresh clone switches to the latest release before setting up", async () => {
  const r = await startInClone(["start"], "v0.0.1");
  assert.match(r.run.stderr, /switched this clone to the latest release, v0\.0\.1/);
  assert.equal(r.branch, null);
  assert.equal(r.tag, "v0.0.1");
  assert.match(r.config, /channel = "release"/);
  // v0.0.1 is this very code: no Tailscale in this sandbox, so it runs local only and stops cleanly on SIGTERM
  assert.match(r.run.stdout, new RegExp(`http://localhost:${r.port}/setup`));
  assert.match(r.run.stdout, /Local only: Tailscale is not running/);
  assert.equal(r.run.status, 0, r.run.stderr + "\n--stdout--\n" + r.run.stdout);
});

test("./devlog start --dev never moves the clone", async () => {
  const r = await startInClone(["start", "--dev"], "v0.0.1");
  assert.equal(r.branch, "main");
  assert.match(r.config, /channel = "dev"/);
  assert.doesNotMatch(r.run.stderr, /switched/);
});

test("./devlog start without any release warns and stays on main", async () => {
  const r = await startInClone(["start"], null);
  assert.equal(r.branch, "main");
  assert.match(r.run.stderr, /unreleased development version/);
  assert.match(r.config, /channel = "release"/);
});


test("devlog update compares the checkout with the release tag, not only the version", async () => {
  const { check, checkout, migrationsAt } = await import("../src/updates.ts");
  // main at the commit before the release commit: package.json already says 0.1.0, but HEAD is not v0.1.0
  const dir = tempDir("devlog-upd-");
  git(dir, "init", "-q");
  mkdirSync(join(dir, "src", "migrations"), { recursive: true });
  writeFileSync(join(dir, "src", "migrations", "0001_init.sql"), "");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "0.1.0" }));
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "feat: work");
  const before = git(dir, "rev-parse", "HEAD");
  writeFileSync(join(dir, "CHANGELOG.md"), "# Changelog\n\n## 0.1.0\n\n* first\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "chore(main): release 0.1.0");
  git(dir, "tag", "v0.1.0");
  git(dir, "checkout", "-q", "-B", "main", before);

  const info = await check({ fetch: false, current: "0.1.0", cwd: dir });
  assert.equal(info.available, true);
  assert.equal(info.reason, "not-at-tag");
  assert.equal(info.at_tag, false);
  assert.equal(info.tag, "v0.1.0");
  assert.equal(await migrationsAt("v0.1.0", dir), 1);

  // a local change still blocks the move
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "0.1.0", edited: true }));
  await assert.rejects(checkout("v0.1.0", dir), /local changes/);
  git(dir, "checkout", "--", "package.json");

  await checkout("v0.1.0", dir);
  assert.equal(exactTag(dir), "v0.1.0");
  const after = await check({ fetch: false, current: "0.1.0", cwd: dir });
  assert.equal(after.available, false);
  assert.equal(after.at_tag, true);

  // an unreleased newer version is never moved back to an older release
  git(dir, "checkout", "-q", "main");
  assert.deepEqual((({ available, reason }) => ({ available, reason }))(await check({ fetch: false, current: "0.2.0", cwd: dir })), { available: false, reason: "ahead" });
  // a newer release is offered as before
  assert.equal((await check({ fetch: false, current: "0.0.9", cwd: dir })).reason, "newer-release");
});
