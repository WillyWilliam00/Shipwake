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

export interface UpdateInfo { current: string; latest: string | null; tag?: string; available: boolean; changes: { version: string; notes: string }[]; error?: string }

export async function check({ fetch = true, current = VERSION } = {}): Promise<UpdateInfo> {
  try {
    if (fetch) await git(["fetch", "--tags", "--quiet", "origin"]);
    const tags = (await git(["tag", "--list", "v*"])).split("\n").filter((t) => parseVersion(t));
    tags.sort(compareVersions);
    const tag = tags.at(-1);
    if (!tag) return { current, latest: null, available: false, changes: [] };
    const latest = tag.replace(/^v/, "");
    const available = compareVersions(latest, current) > 0;
    const changelog = available ? await git(["show", `${tag}:CHANGELOG.md`]).catch(() => "") : "";
    return { current, latest, tag, available, changes: changelogSince(changelog, current) };
  } catch (e) {
    return { current, latest: null, available: false, changes: [], error: (e as Error).message.split("\n")[0] };
  }
}

/** For the web UI notice: at most one network check per day. */
export async function cachedCheck(maxAgeMs = 86400_000): Promise<UpdateInfo> {
  const path = join(dataDir(), "update-check.json");
  try {
    const cached = JSON.parse(readFileSync(path, "utf8"));
    if (Date.now() - cached.checked_at < maxAgeMs && cached.result.current === VERSION) return cached.result;
  } catch { /* no cache yet */ }
  const result = await check();
  if (!result.error) {
    mkdirSync(dataDir(), { recursive: true });
    writeFileSync(path, JSON.stringify({ checked_at: Date.now(), result }));
  }
  return result;
}

const deps = (pkg: string) => JSON.stringify(JSON.parse(pkg).dependencies ?? {});

/** Check out `tag`. Refuses when tracked files have local changes. Returns what was done. */
export async function checkout(tag: string): Promise<{ steps: string[]; dependencies_changed: boolean }> {
  const dirty = (await git(["status", "--porcelain", "--untracked-files=no"])).trim();
  if (dirty) {
    throw new Error(`the clone at ${ROOT} has local changes, so devlog cannot switch versions:\n${dirty}\n` +
      "Keep them with `git stash`, or drop them with `git checkout -- .`, then run `devlog update` again. " +
      "Do not edit the clone: configuration and data live outside it.");
  }
  const before = readFileSync(join(ROOT, "package.json"), "utf8");
  await git(["checkout", "--quiet", tag]);
  const after = readFileSync(join(ROOT, "package.json"), "utf8");
  const steps = [`git checkout ${tag}`];
  const changed = deps(before) !== deps(after);
  if (changed && Object.keys(JSON.parse(after).dependencies ?? {}).length) {
    await exec("npm", ["ci", "--omit=dev", "--no-audit", "--no-fund"], { cwd: ROOT });
    steps.push("npm ci --omit=dev");
  }
  return { steps, dependencies_changed: changed };
}

export const isGitClone = () => existsSync(join(ROOT, ".git"));
