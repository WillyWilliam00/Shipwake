// Bundled agent skills, the `devlog` command on PATH, and where Claude Code and Codex look for skills.
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, rmSync, symlinkSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { LAUNCHER, SKILLS_DIR } from "./paths.ts";

export const SKILLS = ["devlog-record", "devlog-recall"];

export function which(cmd: string): string | null {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    const p = join(dir, cmd);
    if (dir && existsSync(p)) return p;
  }
  return null;
}

/** Skill folders of the agents present on this machine. */
export function skillTargets(home = homedir()): Record<string, string> {
  const out: Record<string, string> = {};
  if (which("claude") || existsSync(join(home, ".claude"))) out.claude = join(home, ".claude", "skills");
  if (which("codex") || existsSync(join(home, ".codex")) || existsSync(join(home, ".agents"))) out.codex = join(home, ".agents", "skills");
  return out;
}

export function skillsInstalled(home = homedir()): Record<string, Record<string, boolean>> {
  const out: Record<string, Record<string, boolean>> = {};
  for (const [agent, dir] of Object.entries(skillTargets(home))) {
    out[agent] = {};
    for (const name of SKILLS) {
      const dest = join(dir, name, "SKILL.md");
      out[agent][name] = existsSync(dest) && readFileSync(dest, "utf8") === readFileSync(join(SKILLS_DIR, name, "SKILL.md"), "utf8");
    }
  }
  return out;
}

export function installSkills(home = homedir()): Record<string, string[]> {
  const done: Record<string, string[]> = {};
  for (const [agent, dir] of Object.entries(skillTargets(home))) {
    mkdirSync(dir, { recursive: true });
    for (const name of SKILLS) {
      const dest = join(dir, name);
      rmSync(dest, { recursive: true, force: true });
      cpSync(join(SKILLS_DIR, name), dest, { recursive: true });
      (done[agent] ??= []).push(dest);
    }
  }
  return done;
}

export const agentClis = () => ({ claude: which("claude"), codex: which("codex") });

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
