// Release channel of the clone. Installs follow the latest release tag (vX.Y.Z); `main` is the
// development branch. A fresh clone is moved to the latest release once, on its first `./devlog start`;
// after that only `devlog update` changes the version. Channel "dev" never moves the clone.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { ROOT, VERSION } from "./paths.ts";

export type Channel = "release" | "dev";

function git(args: string[], cwd: string): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function tryGit(args: string[], cwd: string): string | null {
  try {
    return git(args, cwd);
  } catch {
    return null;
  }
}

const SEMVER_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

export function compareTags(a: string, b: string): number {
  const [x, y] = [a.match(SEMVER_TAG)!.slice(1).map(Number), b.match(SEMVER_TAG)!.slice(1).map(Number)];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

export const isClone = (cwd = ROOT) => existsSync(join(cwd, ".git"));
/** The branch HEAD is on, or null when HEAD is detached (e.g. checked out at a tag). */
export const currentBranch = (cwd = ROOT) => tryGit(["symbolic-ref", "--short", "-q", "HEAD"], cwd) || null;
/** The release tag HEAD is exactly at, if any. */
export const exactTag = (cwd = ROOT) =>
  (tryGit(["tag", "--points-at", "HEAD"], cwd) ?? "").split("\n").filter((t) => SEMVER_TAG.test(t)).sort(compareTags).at(-1) ?? null;
/** The highest vX.Y.Z tag known locally (semver order, not date or string order). */
export const latestTag = (cwd = ROOT) =>
  (tryGit(["tag", "--list", "v*"], cwd) ?? "").split("\n").filter((t) => SEMVER_TAG.test(t)).sort(compareTags).at(-1) ?? null;
/** Tracked files with local changes (untracked files do not block a checkout of a tag). */
export const localChanges = (cwd = ROOT) => tryGit(["status", "--porcelain", "--untracked-files=no"], cwd) ?? "";

export type PinResult =
  | { action: "checked-out"; tag: string; fetchError?: string }
  | { action: "no-release"; fetchError?: string }
  | { action: "dirty"; tag: string; changes: string }
  | { action: "skipped"; reason: "not-a-clone" | "not-on-a-branch" };

/** Move a clone that sits on a branch to the latest release tag. Never touches local changes. */
export function pinToLatestRelease(cwd = ROOT, { fetch = true } = {}): PinResult {
  if (!isClone(cwd)) return { action: "skipped", reason: "not-a-clone" };
  if (!currentBranch(cwd)) return { action: "skipped", reason: "not-on-a-branch" };
  let fetchError: string | undefined;
  if (fetch) {
    try {
      git(["fetch", "--tags", "--quiet", "origin"], cwd);
    } catch (e) {
      fetchError = String((e as { stderr?: string }).stderr || (e as Error).message).trim().split("\n")[0];
    }
  }
  const tag = latestTag(cwd);
  if (!tag) return { action: "no-release", ...(fetchError ? { fetchError } : {}) };
  const changes = localChanges(cwd);
  if (changes) return { action: "dirty", tag, changes };
  git(["checkout", "--quiet", tag], cwd);
  return { action: "checked-out", tag, ...(fetchError ? { fetchError } : {}) };
}

export interface VersionInfo { version: string; channel: Channel; ref: string | null; release: boolean; label: string }

/** What is running: "0.2.0 (release)", "0.2.0 (dev, main)", "0.2.0 (unreleased, main)". */
export function versionInfo(channel: Channel, cwd = ROOT, version = VERSION): VersionInfo {
  const tag = isClone(cwd) ? exactTag(cwd) : null;
  const branch = isClone(cwd) ? currentBranch(cwd) : null;
  const sha = isClone(cwd) ? tryGit(["rev-parse", "--short", "HEAD"], cwd) : null;
  const release = tag === `v${version}`;
  const ref = tag ?? branch ?? sha;
  const kind = channel === "dev" ? "dev" : release ? "release" : "unreleased";
  return { version, channel, ref, release, label: `${version} (${kind}${!release && ref ? `, ${ref}` : ""})` };
}
