// What is running and whether a newer release exists. Releases are GitHub Releases of WillyWilliam00/Shipwake, each
// with shipwake-<version>.tar.gz, SHA256SUMS and an artifact attestation of the archive (docs/agents/decisions.md,
// "Installed from a release bundle"). The list comes from the GitHub API: through gh when it is logged in (no rate
// limit worth the name), else the public API without a token (60 requests an hour per address).
import { execFile, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import type { UpdateInfo } from "@shipwake/shared";
import { z } from "zod";
import { dataDir } from "./config.ts";
import { BUNDLED, ROOT, VERSION } from "./paths.ts";
import { which } from "./which.ts";

const REPO = "WillyWilliam00/Shipwake";

function parseVersion(v: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

export function compareVersions(a: string, b: string): number {
  const [x, y] = [parseVersion(a) ?? [0, 0, 0], parseVersion(b) ?? [0, 0, 0]];
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}

export interface VersionInfo {
  version: string;
  /** release: a bundle from a GitHub Release; dev: a development build (the sources of a git clone). */
  channel: "release" | "dev";
  label: string;
}

/** What is running: "0.5.0 (release)" or "0.5.0 (development build)". */
export function versionInfo(bundled = BUNDLED, version = VERSION): VersionInfo {
  return bundled
    ? { version, channel: "release", label: `${version} (release)` }
    : { version, channel: "dev", label: `${version} (development build)` };
}

/** Said by `update` and `uninstall` in a development build. */
export const DEVELOPMENT_NOTE =
  `This is a development build of Shipwake, run from the sources in ${ROOT}. Update it with git ` +
  "(git pull, then npm ci); shipwake update and shipwake uninstall manage copies installed from a release with install.sh.";

// ---------------------------------------------------------------- GitHub

/** `gh <args>`: its stdout, or a rejection with its stderr. */
export type GhCli = (args: string[]) => Promise<string>;

export interface ReleaseDeps {
  fetch: typeof fetch;
  /** gh when it is installed and logged in, else null (then the public API, and no attestation check). */
  gh: GhCli | null;
  /** The releases API (SHIPWAKE_RELEASES_API replaces GitHub's in tests). */
  api: string;
}

const exec = promisify(execFile);

/** gh, when it is on PATH and logged in. */
function ghCli(): GhCli | null {
  if (!which("gh")) return null;
  if (spawnSync("gh", ["auth", "status"], { stdio: "ignore" }).status !== 0) return null;
  return async (args) => (await exec("gh", args, { maxBuffer: 64 * 1024 * 1024 })).stdout;
}

const GITHUB_API = `https://api.github.com/repos/${REPO}/releases`;

export const defaultDeps = (): ReleaseDeps => ({
  fetch: globalThis.fetch,
  gh: ghCli(),
  api: process.env.SHIPWAKE_RELEASES_API || GITHUB_API,
});

const releaseSchema = z.object({
  tag_name: z.string(),
  draft: z.boolean().optional(),
  prerelease: z.boolean().optional(),
  body: z.string().nullish(),
  assets: z.array(z.object({ name: z.string(), browser_download_url: z.string() })),
});

export interface Release {
  version: string;
  tag: string;
  notes: string;
  /** Asset name -> download URL. */
  assets: Record<string, string>;
}

const archiveName = (version: string) => `shipwake-${version}.tar.gz`;

/** Published releases (no drafts or pre-releases), newest first. */
export async function listReleases(deps: ReleaseDeps): Promise<Release[]> {
  const url = `${deps.api}?per_page=30`;
  let body: unknown;
  if (deps.gh && deps.api === GITHUB_API) {
    body = JSON.parse(await deps.gh(["api", `repos/${REPO}/releases?per_page=30`]));
  } else {
    const res = await deps.fetch(url, { headers: { Accept: "application/vnd.github+json", "User-Agent": "shipwake" } });
    if (!res.ok) {
      const hint = res.status === 403 || res.status === 429 ? " (rate limited: log in to gh to avoid it)" : "";
      throw new Error(`GitHub answered ${res.status} for ${url}${hint}`);
    }
    body = await res.json();
  }
  return z
    .array(releaseSchema)
    .parse(body)
    .filter((r) => !r.draft && !r.prerelease && parseVersion(r.tag_name))
    .map((r) => {
      const version = r.tag_name.replace(/^v/, "");
      return {
        version,
        tag: r.tag_name,
        notes: (r.body ?? "").trim(),
        assets: Object.fromEntries(r.assets.map((a) => [a.name, a.browser_download_url])),
      };
    })
    .sort((a, b) => compareVersions(b.version, a.version));
}

/** Compare the running version with the latest release. Errors become `error`, never a rejection. */
export async function checkUpdate(current = VERSION, deps: ReleaseDeps = defaultDeps()): Promise<UpdateInfo> {
  try {
    const releases = await listReleases(deps);
    const latest = releases[0];
    if (!latest) return { current, latest: null, available: false, changes: [] };
    const order = compareVersions(latest.version, current);
    return {
      current,
      latest: latest.version,
      tag: latest.tag,
      available: order > 0,
      changes: releases
        .filter((r) => compareVersions(r.version, current) > 0)
        .map((r) => ({ version: r.version, notes: r.notes })),
      ...(order > 0 ? { reason: "newer-release" as const } : order < 0 ? { reason: "ahead" as const } : {}),
    };
  } catch (e) {
    return { current, latest: null, available: false, changes: [], error: (e as Error).message.split("\n")[0] ?? "" };
  }
}

/** The release for `version`, or the latest when it is omitted. */
export async function findRelease(deps: ReleaseDeps, version?: string): Promise<Release> {
  const releases = await listReleases(deps);
  const found = version ? releases.find((r) => r.version === version.replace(/^v/, "")) : releases[0];
  if (!found) throw new Error(version ? `Shipwake has no release ${version}` : "Shipwake has no release yet");
  return found;
}

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

async function download(deps: ReleaseDeps, url: string): Promise<Uint8Array> {
  const res = await deps.fetch(url, { headers: { "User-Agent": "shipwake" } });
  if (!res.ok) throw new Error(`download failed (${res.status}): ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

/** The SHA-256 SHA256SUMS lists for `name` (`<hex>  <name>` lines, as sha256sum writes them), or null. */
export function expectedSum(sums: string, name: string): string | null {
  for (const line of sums.split("\n")) {
    const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(line.trim());
    if (m?.[2] === name) return m[1] ?? null;
  }
  return null;
}

export interface Downloaded {
  archive: string;
  version: string;
  sha256: string;
  /** verified with `gh attestation verify`, or skipped (no gh logged in). */
  attestation: "verified" | "skipped";
}

/**
 * Download a release's archive into `dir` and verify it exactly like install.sh: the SHA-256 in SHA256SUMS must
 * match, and when gh is logged in the GitHub artifact attestation must verify. Anything else throws.
 */
export async function downloadRelease(release: Release, dir: string, deps: ReleaseDeps): Promise<Downloaded> {
  const name = archiveName(release.version);
  const archiveUrl = release.assets[name];
  const sumsUrl = release.assets.SHA256SUMS;
  if (!archiveUrl || !sumsUrl) throw new Error(`release ${release.tag} has no ${archiveUrl ? "SHA256SUMS" : name}`);
  const want = expectedSum(new TextDecoder().decode(await download(deps, sumsUrl)), name);
  if (!want) throw new Error(`SHA256SUMS of ${release.tag} does not list ${name}`);
  const data = await download(deps, archiveUrl);
  const have = sha256(data);
  if (have !== want) throw new Error(`checksum mismatch for ${name} (expected ${want}, got ${have}): not installed`);
  mkdirSync(dir, { recursive: true });
  const archive = join(dir, name);
  writeFileSync(archive, data);
  let attestation: Downloaded["attestation"] = "skipped";
  if (deps.gh) {
    try {
      await deps.gh(["attestation", "verify", archive, "--repo", REPO]);
    } catch (e) {
      const detail = ((e as { stderr?: string }).stderr || (e as Error).message).trim();
      throw new Error(`the attestation of ${name} does not verify: not installed\n${detail}`, { cause: e });
    }
    attestation = "verified";
  }
  return { archive, version: release.version, sha256: have, attestation };
}

// ---------------------------------------------------------------- the web UI's notice

const cacheSchema = z.object({
  checked_at: z.number(),
  result: z.looseObject({ current: z.string() }),
});

/** For the web UI notice: at most one network check per day and version. */
export async function cachedUpdateCheck(maxAgeMs = 86400_000): Promise<UpdateInfo> {
  const path = join(dataDir(), "update-check.json");
  try {
    const cached = cacheSchema.parse(JSON.parse(readFileSync(path, "utf8")));
    if (Date.now() - cached.checked_at < maxAgeMs && cached.result.current === VERSION) {
      return cached.result as UpdateInfo;
    }
  } catch {
    // no cache yet
  }
  const result = await checkUpdate();
  if (!result.error) {
    mkdirSync(dataDir(), { recursive: true });
    writeFileSync(path, JSON.stringify({ checked_at: Date.now(), result }));
  }
  return result;
}
