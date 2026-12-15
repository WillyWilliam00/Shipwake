// `devlog update`: devlog runs from a git clone, so updating means checking out the latest release tag.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { dataDir } from "./config.ts";
import { ROOT, VERSION } from "./paths.ts";

const exec = promisify(execFile);

export async function git(args: string[], cwd = ROOT): Promise<string> {
  const { stdout } = await exec("git", args, { cwd, maxBuffer: 16 * 1024 * 1024 });
  return stdout;
}

export function parseVersion(v: string): [number, number, number] | null {
  const m = v.trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function compareVersions(a: string, b: string): number {
  const [x, y] = [parseVersion(a) ?? [0, 0, 0], parseVersion(b) ?? [0, 0, 0]];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

/** Sections of a release-please CHANGELOG.md newer than `current`, newest first. */
export function changelogSince(changelog: string, current: string): { version: string; notes: string }[] {
  const out: { version: string; notes: string }[] = [];
  let section: { version: string; lines: string[] } | null = null;
  for (const line of changelog.split("\n")) {
    const m = line.match(/^##\s+\[?v?(\d+\.\d+\.\d+)/);
    if (m) {
      if (section) out.push({ version: section.version, notes: section.lines.join("\n").trim() });
      section = { version: m[1], lines: [] };
    } else section?.lines.push(line);
  }
  if (section) out.push({ version: section.version, notes: section.lines.join("\n").trim() });
  return out.filter((s) => compareVersions(s.version, current) > 0);
}

export interface UpdateInfo {
  current: string;
  latest: string | null;
  tag?: string;
  available: boolean;
  changes: { version: string; notes: string }[];
  /** true when HEAD is exactly the latest release tag's commit */
  at_tag?: boolean;
  /** why an update is (not) offered: "newer-release", "not-at-tag" (same version, other commit), "ahead" (unreleased newer version) */
  reason?: "newer-release" | "not-at-tag" | "ahead";
  error?: string;
}

/**
 * Compare what is checked out with the latest release tag. Not only the version string: a clone on `main`
 * at a commit before the release commit already says 0.1.0 in package.json but is not the 0.1.0 release,
 * so whenever HEAD is not exactly at the latest tag's commit, moving to the tag is offered. A clone whose
 * version is newer than every release (unreleased work) is never moved backwards.
 */
export async function check({ fetch = true, current = VERSION, cwd = ROOT } = {}): Promise<UpdateInfo> {
  try {
    if (fetch) await git(["fetch", "--tags", "--quiet", "origin"], cwd);
    const tags = (await git(["tag", "--list", "v*"], cwd)).split("\n").filter((t) => parseVersion(t));
    tags.sort(compareVersions);
    const tag = tags.at(-1);
    if (!tag) return { current, latest: null, available: false, changes: [] };
    const latest = tag.replace(/^v/, "");
    const [head, tagCommit] = (await git(["rev-parse", "HEAD", `${tag}^{commit}`], cwd)).trim().split("\n");
    const atTag = head === tagCommit;
    const order = compareVersions(latest, current);
    const reason = atTag ? undefined : order > 0 ? "newer-release" : order === 0 ? "not-at-tag" : "ahead";
    const available = reason === "newer-release" || reason === "not-at-tag";
    const changelog = order > 0 ? await git(["show", `${tag}:CHANGELOG.md`], cwd).catch(() => "") : "";
    return { current, latest, tag, available, changes: changelogSince(changelog, current), at_tag: atTag, ...(reason ? { reason } : {}) };
  } catch (e) {
    return { current, latest: null, available: false, changes: [], error: (e as Error).message.split("\n")[0] };
  }
}

/** Highest migration number shipped in `tag` (0 if it has none), to refuse checking out code older than the database. */
export async function migrationsAt(tag: string, cwd = ROOT): Promise<number> {
  const names = (await git(["ls-tree", "--name-only", `${tag}:src/migrations`], cwd).catch(() => "")).split("\n");
  return Math.max(0, ...names.filter((n) => n.endsWith(".sql")).map((n) => parseInt(n, 10)).filter(Number.isFinite));
}

/** For the web UI notice: at most one network check per day. */
export async function cachedCheck(maxAgeMs = 86400_000): Promise<UpdateInfo> {
  const path = join(dataDir(), "update-check.json");
  // a cached answer is only valid for the same checkout: `devlog update` may have moved HEAD since
  const head = (await git(["rev-parse", "HEAD"]).catch(() => "")).trim();
  try {
    const cached = JSON.parse(readFileSync(path, "utf8"));
    if (Date.now() - cached.checked_at < maxAgeMs && cached.result.current === VERSION && cached.head === head) return cached.result;
  } catch { /* no cache yet */ }
  const result = await check();
  if (!result.error) {
    mkdirSync(dataDir(), { recursive: true });
    writeFileSync(path, JSON.stringify({ checked_at: Date.now(), head, result }));
  }
  return result;
}

const deps = (pkg: string) => JSON.stringify(JSON.parse(pkg).dependencies ?? {});

/** Check out `tag`. Refuses when tracked files have local changes. Returns what was done. */
export async function checkout(tag: string, cwd = ROOT): Promise<{ steps: string[]; dependencies_changed: boolean }> {
  const dirty = (await git(["status", "--porcelain", "--untracked-files=no"], cwd)).trim();
  if (dirty) {
    throw new Error(`the clone at ${cwd} has local changes, so devlog cannot switch versions:\n${dirty}\n` +
      "Keep them with `git stash`, or drop them with `git checkout -- .`, then run `devlog update` again. " +
      "Do not edit the clone: configuration and data live outside it.");
  }
  const before = readFileSync(join(cwd, "package.json"), "utf8");
  await git(["checkout", "--quiet", tag], cwd);
  const after = readFileSync(join(cwd, "package.json"), "utf8");
  const steps = [`git checkout ${tag}`];
  const changed = deps(before) !== deps(after);
  if (changed && Object.keys(JSON.parse(after).dependencies ?? {}).length) {
    await exec("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund"], { cwd });
    steps.push("npm ci --omit=dev");
  }
  return { steps, dependencies_changed: changed };
}

export const isGitClone = () => existsSync(join(ROOT, ".git"));
