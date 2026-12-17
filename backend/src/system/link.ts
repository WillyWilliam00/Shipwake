// Whether `shipwake` is on PATH: install.sh links ~/.local/bin/shipwake -> <app>/current/bin/shipwake. This only reports.
import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { LAUNCHER } from "./paths.ts";

const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
};

export function linkStatus(home = homedir()): {
  path: string;
  linked: boolean;
  on_path: boolean;
  target: string | null;
} {
  const binDir = join(home, ".local", "bin");
  const path = join(binDir, "shipwake");
  let target: string | null = null;
  try {
    if (lstatSync(path).isSymbolicLink()) target = resolve(binDir, readlinkSync(path));
  } catch {
    // missing
  }
  const onPath = (process.env.PATH ?? "").split(delimiter).some((d) => resolve(d) === binDir);
  const launcher = real(LAUNCHER);
  return { path, linked: !!target && !!launcher && real(path) === launcher, on_path: onPath, target };
}
