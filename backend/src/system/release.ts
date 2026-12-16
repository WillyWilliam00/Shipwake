// What is running and whether a newer release exists. devlog runs from a git clone that follows release tags
// (vX.Y.Z); moving the clone (`devlog start`'s first run, `devlog update`) stays in the old code until phase 3.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { UpdateInfo } from "@devlog/shared";
import { z } from "zod";
import { dataDir } from "./config.ts";
import { ROOT, VERSION } from "./paths.ts";

export type Channel = "release" | "dev";

function tryGit(args: string[], cwd: string): string | null {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch {
    return null;
  }
}

const exec = promisify(execFile);
async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await exec("git", args, { cwd, maxBuffer: 16 * 1024 * 1024 });
  return stdout;
}

function parseVersion(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function compareVersions(a: string, b: string): number {
  const [x, y] = [parseVersion(a) ?? [0, 0, 0], parseVersion(b) ?? [0, 0, 0]];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

const releaseTags = (list: string | null) =>
  (list ?? "")
    .split("\n")
    .filter((t) => /^v\d+\.\d+\.\d+$/.test(t))
    .sort(compareVersions);

const isClone = (cwd: string) => existsSync(join(cwd, ".git"));

/** The highest vX.Y.Z tag known locally (semver order). */
export const latestTag = (cwd = ROOT) => releaseTags(tryGit(["tag", "--list", "v*"], cwd)).at(-1) ?? null;

export interface VersionInfo {
  version: string;
  channel: Channel;
  ref: string | null;
  release: boolean;
  label: string;
}

/** What is running: "0.2.0 (release)", "0.2.0 (dev, main)", "0.2.0 (unreleased, main)". */
export function versionInfo(channel: Channel, cwd = ROOT, version = VERSION): VersionInfo {
  const clone = isClone(cwd);
  const tag = clone ? (releaseTags(tryGit(["tag", "--points-at", "HEAD"], cwd)).at(-1) ?? null) : null;
  const branch = clone ? tryGit(["symbolic-ref", "--short", "-q", "HEAD"], cwd) || null : null;
  const sha = clone ? tryGit(["rev-parse", "--short", "HEAD"], cwd) : null;
  const release = tag === `v${version}`;
  const ref = tag ?? branch ?? sha;
  const kind = channel === "dev" ? "dev" : release ? "release" : "unreleased";
  return { version, channel, ref, release, label: `${version} (${kind}${!release && ref ? `, ${ref}` : ""})` };
}

/** Sections of a release-please CHANGELOG.md newer than `current`, newest first. */
export function changelogSince(changelog: string, current: string): { version: string; notes: string }[] {
  const out: { version: string; notes: string }[] = [];
  let section: { version: string; lines: string[] } | null = null;
  for (const line of changelog.split("\n")) {
    const m = /^##\s+\[?v?(\d+\.\d+\.\d+)/.exec(line);
    if (m) {
      if (section) out.push({ version: section.version, notes: section.lines.join("\n").trim() });
      section = { version: m[1], lines: [] };
    } else section?.lines.push(line);
  }
  if (section) out.push({ version: section.version, notes: section.lines.join("\n").trim() });
  return out.filter((s) => compareVersions(s.version, current) > 0);
}

/**
 * Compare what is checked out with the latest release tag. Not only the version string: a clone on `main` at a
 * commit before the release commit already says that version but is not the release, so whenever HEAD is not
 * exactly at the latest tag's commit, moving to the tag is offered. A newer, unreleased version is never moved back.
 */
async function checkUpdate({ fetch = true, current = VERSION, cwd = ROOT } = {}): Promise<UpdateInfo> {
  try {
    if (fetch) await git(["fetch", "--tags", "--quiet", "origin"], cwd);
    const tag = releaseTags(await git(["tag", "--list", "v*"], cwd)).at(-1);
    if (!tag) return { current, latest: null, available: false, changes: [] };
    const latest = tag.replace(/^v/, "");
    const [head, tagCommit] = (await git(["rev-parse", "HEAD", `${tag}^{commit}`], cwd)).trim().split("\n");
    const atTag = head === tagCommit;
    const order = compareVersions(latest, current);
    const reason = atTag ? undefined : order > 0 ? "newer-release" : order === 0 ? "not-at-tag" : "ahead";
    const changelog = order > 0 ? await git(["show", `${tag}:CHANGELOG.md`], cwd).catch(() => "") : "";
    return {
      current,
      latest,
      tag,
      available: reason === "newer-release" || reason === "not-at-tag",
      changes: changelogSince(changelog, current),
      at_tag: atTag,
      ...(reason ? { reason } : {}),
    };
  } catch (e) {
    return { current, latest: null, available: false, changes: [], error: (e as Error).message.split("\n")[0] ?? "" };
  }
}

const cacheSchema = z.object({
  checked_at: z.number(),
  head: z.string(),
  result: z.looseObject({ current: z.string() }),
});

/** For the web UI notice: at most one network check per day, per checkout. */
export async function cachedUpdateCheck(maxAgeMs = 86400_000): Promise<UpdateInfo> {
  const path = join(dataDir(), "update-check.json");
  const head = (await git(["rev-parse", "HEAD"], ROOT).catch(() => "")).trim();
  try {
    const cached = cacheSchema.parse(JSON.parse(readFileSync(path, "utf8")));
    if (Date.now() - cached.checked_at < maxAgeMs && cached.result.current === VERSION && cached.head === head) {
      return cached.result as UpdateInfo;
    }
  } catch {
    // no cache yet
  }
  const result = await checkUpdate();
  if (!result.error) {
    mkdirSync(dataDir(), { recursive: true });
    writeFileSync(path, JSON.stringify({ checked_at: Date.now(), head, result }));
  }
  return result;
}
