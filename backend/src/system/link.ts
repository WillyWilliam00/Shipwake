// Whether `devlog` is on PATH (~/.local/bin/devlog -> the clone's launcher). `devlog link` itself stays in the old
// code until phase 3; this only reports.
import { lstatSync, readlinkSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { LAUNCHER } from "./paths.ts";

export function linkStatus(home = homedir()): {
  path: string;
  linked: boolean;
  on_path: boolean;
  target: string | null;
} {
  const binDir = join(home, ".local", "bin");
  const path = join(binDir, "devlog");
  let target: string | null = null;
  try {
    if (lstatSync(path).isSymbolicLink()) target = resolve(binDir, readlinkSync(path));
  } catch {
    // missing
  }
  const onPath = (process.env.PATH ?? "").split(delimiter).some((d) => resolve(d) === binDir);
  return { path, linked: target === LAUNCHER, on_path: onPath, target };
}
