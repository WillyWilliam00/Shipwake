import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { tempDir } from "../test-helpers.ts";
import {
  checkUpdate,
  compareVersions,
  downloadRelease,
  expectedSum,
  findRelease,
  listReleases,
  versionInfo,
  type GhCli,
  type ReleaseDeps,
} from "./release.ts";

const API = "https://example.test/repos/acme/shipwake/releases";
const archive = new TextEncoder().encode("an invented archive");
const sum = createHash("sha256").update(archive).digest("hex");

const release = (version: string, extra: object = {}) => ({
  tag_name: `v${version}`,
  draft: false,
  prerelease: false,
  body: `Notes of ${version}.`,
  assets: ["SHA256SUMS", `shipwake-${version}.tar.gz`, "install.sh"].map((name) => ({
    name,
    browser_download_url: `https://example.test/download/v${version}/${name}`,
  })),
  ...extra,
});

/** A fake GitHub: the releases list and the files of each release. */
function fakeFetch(files: Record<string, Uint8Array | string>, releases: unknown[] = []) {
  return vi.fn((url: string) => {
    if (url.startsWith(API)) return Promise.resolve(Response.json(releases));
    const body = files[url.split("/").pop() ?? ""];
    return Promise.resolve(body === undefined ? new Response("not found", { status: 404 }) : new Response(body));
  }) as unknown as typeof fetch;
}

const deps = (fetcher: typeof fetch, gh: GhCli | null = null): ReleaseDeps => ({ fetch: fetcher, gh, api: API });

describe("versions", () => {
  it("compares semver numerically and labels the build", () => {
    expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
    expect(compareVersions("v1.2.3", "1.2.3")).toBe(0);
    expect(compareVersions("1.2.3", "1.3.0")).toBeLessThan(0);
    expect(versionInfo(true, "1.2.3")).toEqual({ version: "1.2.3", channel: "release", label: "1.2.3 (release)" });
    expect(versionInfo(false, "1.2.3").label).toBe("1.2.3 (development build)");
  });

  it("reads SHA256SUMS lines", () => {
    const sums = `${sum}  shipwake-1.0.0.tar.gz\n${"b".repeat(64)} *install.sh\n`;
    expect(expectedSum(sums, "shipwake-1.0.0.tar.gz")).toBe(sum);
    expect(expectedSum(sums, "install.sh")).toBe("b".repeat(64));
    expect(expectedSum(sums, "shipwake-2.0.0.tar.gz")).toBeNull();
  });
});

describe("releases", () => {
  it("lists published releases newest first, without drafts, pre-releases or other tags", async () => {
    const list = [
      release("0.9.0"),
      release("0.10.0"),
      release("0.11.0", { draft: true }),
      release("0.12.0", { prerelease: true }),
      { ...release("0.1.0"), tag_name: "nightly" },
    ];
    const r = await listReleases(deps(fakeFetch({}, list)));
    expect(r.map((x) => x.version)).toEqual(["0.10.0", "0.9.0"]);
    expect(r[0]?.assets["shipwake-0.10.0.tar.gz"]).toBe("https://example.test/download/v0.10.0/shipwake-0.10.0.tar.gz");
  });

  it("reports a newer release with the notes of every version in between", async () => {
    const fetch = fakeFetch({}, [release("0.3.0"), release("0.2.0"), release("0.1.0")]);
    const info = await checkUpdate("0.1.0", deps(fetch));
    expect(info).toMatchObject({ current: "0.1.0", latest: "0.3.0", available: true, reason: "newer-release" });
    expect(info.changes.map((c) => c.version)).toEqual(["0.3.0", "0.2.0"]);
    expect(await checkUpdate("0.3.0", deps(fetch))).toMatchObject({ available: false, changes: [] });
    expect(await checkUpdate("0.4.0", deps(fetch))).toMatchObject({ available: false, reason: "ahead" });
  });

  it("turns API errors into an error field, with a hint on rate limits", async () => {
    const limited = vi.fn(() =>
      Promise.resolve(new Response("rate limited", { status: 403 })),
    ) as unknown as typeof fetch;
    const info = await checkUpdate("0.1.0", deps(limited));
    expect(info.available).toBe(false);
    expect(info.error).toMatch(/403.*log in to gh/);
  });

  it("finds a given version or says it does not exist", async () => {
    const d = deps(fakeFetch({}, [release("0.2.0"), release("0.1.0")]));
    expect((await findRelease(d)).version).toBe("0.2.0");
    expect((await findRelease(d, "v0.1.0")).version).toBe("0.1.0");
    await expect(findRelease(d, "0.5.0")).rejects.toThrow(/no release 0.5.0/);
  });
});

describe("downloadRelease", () => {
  const rel = {
    version: "1.0.0",
    tag: "v1.0.0",
    notes: "",
    assets: {
      "shipwake-1.0.0.tar.gz": "https://example.test/download/v1.0.0/shipwake-1.0.0.tar.gz",
      SHA256SUMS: "https://example.test/download/v1.0.0/SHA256SUMS",
    },
  };

  it("writes the archive when the checksum matches; the attestation is skipped without gh", async () => {
    const dir = tempDir();
    const fetch = fakeFetch({ "shipwake-1.0.0.tar.gz": archive, SHA256SUMS: `${sum}  shipwake-1.0.0.tar.gz\n` });
    const d = await downloadRelease(rel, dir, deps(fetch));
    expect(d).toEqual({
      archive: join(dir, "shipwake-1.0.0.tar.gz"),
      version: "1.0.0",
      sha256: sum,
      attestation: "skipped",
    });
    expect(readFileSync(d.archive)).toEqual(Buffer.from(archive));
  });

  it("refuses a checksum mismatch and writes nothing", async () => {
    const dir = tempDir();
    const fetch = fakeFetch({
      "shipwake-1.0.0.tar.gz": archive,
      SHA256SUMS: `${"0".repeat(64)}  shipwake-1.0.0.tar.gz\n`,
    });
    await expect(downloadRelease(rel, dir, deps(fetch))).rejects.toThrow(/checksum mismatch/);
    expect(existsSync(join(dir, "shipwake-1.0.0.tar.gz"))).toBe(false);
  });

  it("refuses an archive SHA256SUMS does not list, or a missing asset", async () => {
    const fetch = fakeFetch({ "shipwake-1.0.0.tar.gz": archive, SHA256SUMS: `${sum}  other.tar.gz\n` });
    await expect(downloadRelease(rel, tempDir(), deps(fetch))).rejects.toThrow(/does not list/);
    const noSums = { ...rel, assets: { "shipwake-1.0.0.tar.gz": rel.assets["shipwake-1.0.0.tar.gz"] } };
    await expect(downloadRelease(noSums, tempDir(), deps(fetch))).rejects.toThrow(/has no SHA256SUMS/);
  });

  it("verifies the attestation with gh, and refuses when it does not verify", async () => {
    const fetch = fakeFetch({ "shipwake-1.0.0.tar.gz": archive, SHA256SUMS: `${sum}  shipwake-1.0.0.tar.gz\n` });
    const ok = vi.fn((_args: string[]) => Promise.resolve(""));
    const d = await downloadRelease(rel, tempDir(), deps(fetch, ok));
    expect(d.attestation).toBe("verified");
    expect(ok).toHaveBeenCalledWith(["attestation", "verify", d.archive, "--repo", "WillyWilliam00/Shipwake"]);
    const bad = () => Promise.reject(Object.assign(new Error("exit 1"), { stderr: "no matching attestations" }));
    await expect(downloadRelease(rel, tempDir(), deps(fetch, bad))).rejects.toThrow(/does not verify/);
  });
});
