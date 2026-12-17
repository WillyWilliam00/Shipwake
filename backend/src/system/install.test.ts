import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tempDir } from "../test-helpers.ts";
import { appDir, extractRelease, linkedVersion, removeInstall, rollback, setLink, switchTo } from "./install.ts";

/** A minimal bundle archive shipwake-<version>.tar.gz (bin/shipwake and VERSION) in a temporary folder. */
function fakeArchive(version: string, contents = version): string {
  const dir = tempDir();
  const top = join(dir, `shipwake-${version}`);
  mkdirSync(join(top, "bin"), { recursive: true });
  writeFileSync(join(top, "bin", "shipwake"), "#!/bin/sh\n", { mode: 0o755 });
  writeFileSync(join(top, "VERSION"), `${contents}\n`);
  const archive = join(dir, `shipwake-${version}.tar.gz`);
  execFileSync("tar", ["-czf", archive, "-C", dir, `shipwake-${version}`]);
  return archive;
}

/** An app folder with these versions installed (`current` on the last one). */
function app(...versions: string[]): string {
  const dir = join(tempDir(), "app");
  mkdirSync(dir);
  for (const v of versions) switchTo(dir, (extractRelease(fakeArchive(v), v, dir), v));
  return dir;
}

describe("installed layout", () => {
  it("is found from the bundle only when install.sh made app/current", () => {
    const dir = app("1.0.0");
    expect(appDir(join(dir, "1.0.0"), true)).toBe(dir);
    expect(appDir(join(dir, "1.0.0"), false)).toBeNull();
    expect(appDir(join(tempDir(), "shipwake-1.0.0"), true)).toBeNull();
  });

  it("switches links by renaming a new one over the old", () => {
    const dir = tempDir();
    setLink(dir, "current", "1.0.0");
    setLink(dir, "current", "2.0.0");
    expect(readlinkSync(join(dir, "current"))).toBe("2.0.0");
    expect(lstatSync(join(dir, "current")).isSymbolicLink()).toBe(true);
  });
});

describe("extractRelease", () => {
  it("extracts into <app>/<version> and replaces a copy of the same version", () => {
    const dir = app();
    extractRelease(fakeArchive("1.0.0"), "1.0.0", dir);
    writeFileSync(join(dir, "1.0.0", "stale"), "x");
    extractRelease(fakeArchive("1.0.0"), "1.0.0", dir);
    expect(readFileSync(join(dir, "1.0.0", "VERSION"), "utf8")).toBe("1.0.0\n");
    expect(existsSync(join(dir, "1.0.0", "stale"))).toBe(false);
  });

  it("refuses an archive whose VERSION is not the expected one, and leaves no temporary folder", () => {
    const dir = app();
    expect(() => extractRelease(fakeArchive("1.0.0", "9.9.9"), "1.0.0", dir)).toThrow(/does not contain/);
    expect(existsSync(join(dir, "1.0.0"))).toBe(false);
    expect(execFileSync("ls", ["-A", dir], { encoding: "utf8" })).toBe("");
  });
});

describe("update and rollback", () => {
  it("keeps the replaced version as previous and removes older ones", () => {
    const dir = app("1.0.0", "1.1.0");
    expect(linkedVersion(dir, "current")).toBe("1.1.0");
    expect(linkedVersion(dir, "previous")).toBe("1.0.0");
    extractRelease(fakeArchive("1.2.0"), "1.2.0", dir);
    expect(switchTo(dir, "1.2.0")).toEqual({ current: "1.2.0", previous: "1.1.0", removed: ["1.0.0"] });
    expect(existsSync(join(dir, "1.0.0"))).toBe(false);
  });

  it("rolls back and forward by swapping current and previous", () => {
    const dir = app("1.0.0", "1.1.0");
    expect(rollback(dir)).toEqual({ from: "1.1.0", to: "1.0.0" });
    expect(linkedVersion(dir, "current")).toBe("1.0.0");
    expect(rollback(dir)).toEqual({ from: "1.0.0", to: "1.1.0" });
  });

  it("refuses a rollback without a previous version", () => {
    expect(() => rollback(app("1.0.0"))).toThrow(/no previous version/);
  });
});

describe("removeInstall", () => {
  it("removes the app folder and the Shipwake links into it, nothing else", () => {
    const home = tempDir();
    const dir = app("1.0.0");
    const bin = join(home, ".local", "bin");
    mkdirSync(bin, { recursive: true });
    symlinkSync(join(dir, "current", "bin", "shipwake"), join(bin, "shipwake"));
    const custom = join(home, "bin", "shipwake");
    mkdirSync(join(home, "bin"));
    symlinkSync(join(dir, "current", "bin", "shipwake"), custom);
    writeFileSync(join(dir, "bin-link"), `${custom}\n`);
    const other = join(home, "bin", "other");
    symlinkSync("/usr/bin/env", other);
    expect(removeInstall(dir, home)).toEqual([custom, join(bin, "shipwake"), dir]);
    expect(existsSync(dir)).toBe(false);
    expect(lstatSync(other).isSymbolicLink()).toBe(true);
  });

  it("leaves a shipwake command that is not a link into the app folder", () => {
    const home = tempDir();
    const dir = app("1.0.0");
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    writeFileSync(join(home, ".local", "bin", "shipwake"), "someone else's\n");
    expect(removeInstall(dir, home)).toEqual([dir]);
    expect(existsSync(join(home, ".local", "bin", "shipwake"))).toBe(true);
  });
});
