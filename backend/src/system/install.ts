// The installed copies of Shipwake, as install.sh lays them out (it does the same steps in sh):
//
//   <prefix>/share/shipwake/app/<version>/   one extracted release bundle per version (the current and the previous)
//   <prefix>/share/shipwake/app/current      -> <version>, switched atomically (a new link renamed over the old one)
//   <prefix>/share/shipwake/app/previous     -> <version> it replaced, for `shipwake update --rollback`
//   <prefix>/share/shipwake/app/bin-link     where install.sh linked <prefix>/bin/shipwake -> app/current/bin/shipwake
//
// The prefix is ~/.local by default, so the app folder sits next to the database in ~/.local/share/shipwake. A running
// Shipwake finds the folder from its own bundle (<app>/<version>/lib/cli.mjs), so a custom --prefix needs no config.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { BUNDLED, ROOT } from "./paths.ts";

const isLink = (p: string) => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};

/** The app folder this bundle was installed into by install.sh, or null (a development build, or an archive
 * extracted by hand). */
export function appDir(root = ROOT, bundled = BUNDLED): string | null {
  if (!bundled) return null;
  const dir = dirname(root);
  return isLink(join(dir, "current")) ? dir : null;
}

/** The version a link of the app folder (`current`, `previous`) points at, or null. */
export function linkedVersion(app: string, name: "current" | "previous"): string | null {
  try {
    return basename(readlinkSync(join(app, name)));
  } catch {
    return null;
  }
}

/** Point `<dir>/<name>` at `target` in one step: a new link renamed over the old one (rename(2) is atomic). */
export function setLink(dir: string, name: string, target: string): void {
  const tmp = join(dir, `.${name}.${process.pid}`);
  rmSync(tmp, { force: true });
  symlinkSync(target, tmp);
  renameSync(tmp, join(dir, name));
}

/** Extract a verified archive into `<app>/<version>`, replacing a copy of the same version. Returns the folder. */
export function extractRelease(archive: string, version: string, app: string): string {
  const tmp = mkdtempSync(join(app, ".extract-"));
  try {
    execFileSync("tar", ["-xzf", archive, "-C", tmp], { stdio: ["ignore", "ignore", "pipe"] });
    const src = join(tmp, `shipwake-${version}`);
    let found = "";
    try {
      found = readFileSync(join(src, "VERSION"), "utf8").trim();
    } catch {
      // checked below
    }
    if (found !== version || !existsSync(join(src, "bin", "shipwake"))) {
      throw new Error(`${basename(archive)} does not contain shipwake-${version}/bin/shipwake and VERSION ${version}`);
    }
    const dest = join(app, version);
    if (existsSync(dest)) {
      // the running copy may be this one: move it aside, never leave a half-written folder
      const old = join(tmp, "old");
      renameSync(dest, old);
    }
    renameSync(src, dest);
    return dest;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Remove every version folder but the current and the previous one. Returns what was removed. */
function prune(app: string): string[] {
  const keep = new Set([linkedVersion(app, "current"), linkedVersion(app, "previous")]);
  const removed: string[] = [];
  for (const entry of readdirSync(app, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".") || keep.has(entry.name)) continue;
    rmSync(join(app, entry.name), { recursive: true, force: true });
    removed.push(entry.name);
  }
  return removed;
}

/** Make `version` current; the version it replaces becomes `previous`; older ones are removed. */
export function switchTo(
  app: string,
  version: string,
): { current: string; previous: string | null; removed: string[] } {
  const before = linkedVersion(app, "current");
  if (before && before !== version && existsSync(join(app, before))) setLink(app, "previous", before);
  setLink(app, "current", version);
  return { current: version, previous: linkedVersion(app, "previous"), removed: prune(app) };
}

/** Swap `current` and `previous`. */
export function rollback(app: string): { from: string; to: string } {
  const to = linkedVersion(app, "previous");
  const from = linkedVersion(app, "current");
  if (!to || !existsSync(join(app, to))) throw new Error("there is no previous version to roll back to");
  setLink(app, "current", to);
  if (from) setLink(app, "previous", from);
  return { from: from ?? "?", to };
}

/** The `shipwake` links that point into the app folder: the one install.sh recorded and ~/.local/bin/shipwake. */
function binLinks(app: string, home: string): string[] {
  const candidates = [join(home, ".local", "bin", "shipwake")];
  try {
    candidates.unshift(readFileSync(join(app, "bin-link"), "utf8").trim());
  } catch {
    // install.sh could not link (a file was in the way)
  }
  const inApp = (p: string) => {
    try {
      return resolve(dirname(p), readlinkSync(p)).startsWith(resolve(app) + "/");
    } catch {
      return false;
    }
  };
  return [...new Set(candidates.filter((p) => p && isLink(p) && inApp(p)))];
}

/** Remove the app folder and the `shipwake` link(s) to it. Data and config are not touched here. */
export function removeInstall(app: string, home = homedir()): string[] {
  const removed: string[] = [];
  for (const link of binLinks(app, home)) {
    unlinkSync(link);
    removed.push(link);
  }
  rmSync(app, { recursive: true, force: true });
  removed.push(app);
  return removed;
}
