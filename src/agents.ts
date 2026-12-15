// The `devlog` command on PATH (`devlog link`) and finding commands. Skills are in skills.ts.
import { existsSync, lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { LAUNCHER } from "./paths.ts";

export function which(cmd: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const p = join(dir, cmd);
    if (dir && existsSync(p)) return p;
  }
  return null;
}

// ---- `devlog link`: ~/.local/bin/devlog -> <clone>/devlog

export const linkPath = (home = homedir()) => join(home, ".local", "bin", "devlog");

export function linkStatus(home = homedir()): { path: string; linked: boolean; on_path: boolean; target: string | null } {
  const path = linkPath(home);
  let target: string | null = null;
  try {
    if (lstatSync(path).isSymbolicLink()) target = resolve(join(path, ".."), readlinkSync(path));
  } catch { /* missing */ }
  const binDir = join(home, ".local", "bin");
  const onPath = (process.env.PATH ?? "").split(delimiter).some((d) => resolve(d) === binDir);
  return { path, linked: target === LAUNCHER, on_path: onPath, target };
}

export function link(home = homedir()) {
  const status = linkStatus(home);
  if (!status.linked) {
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    let exists = false;
    try { lstatSync(status.path); exists = true; } catch { /* missing */ }
    if (exists && !status.target) throw new Error(`${status.path} exists and is not a symlink; move it away and run \`./devlog link\` again`);
    if (exists) rmSync(status.path);
    symlinkSync(LAUNCHER, status.path);
  }
  const after = linkStatus(home);
  return { ...after, hint: after.on_path ? null : `add ~/.local/bin to your PATH, e.g. echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.${process.env.SHELL?.endsWith("zsh") ? "zshrc" : "bashrc"}` };
}
