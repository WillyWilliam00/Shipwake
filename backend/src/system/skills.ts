// Installing the product skills (skills/<name>/) for every coding agent on this machine.
//
// ~/.agents/skills/<name>/ is the shared location most agents read (Codex, Gemini CLI, Cursor, Copilot, OpenCode,
// Amp, Goose, Windsurf, Cline, Kiro CLI, Factory Droid, …): Shipwake always writes a real copy there, with a
// `.shipwake-version` marker. Agents that do not read it get a symlink to that copy in their own folder (today only
// Claude Code, in ~/.claude/skills or $CLAUDE_CONFIG_DIR/skills), or a copy if symlinking fails or --copy is given.
// Folders without Shipwake's marker are never overwritten or deleted: they are reported.
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import type { InstallResult, SkillsStatus } from "@shipwake/shared";
import { SKILLS_DIR, VERSION } from "./paths.ts";
import { which } from "./which.ts";

export const SKILLS = ["shipwake-record", "shipwake-recall"];
export const MARKER = ".shipwake-version";

/** The home and environment to install into (a temporary one in tests). */
export interface Env {
  home: string;
  env: Record<string, string | undefined>;
}
const defaultEnv = (): Env => ({ home: homedir(), env: process.env });

export interface AgentDef {
  id: string;
  name: string;
  /** Present when one of these commands is on PATH, folders (relative to home) exist, or variables are set. */
  commands: string[];
  dirs: string[];
  vars?: string[];
  /** Reads ~/.agents/skills: nothing more to do for it. */
  readsShared: boolean;
  /** Its own skills folder, for agents that do not read the shared one (Shipwake links into it). */
  skillsDir?: (e: Env) => string;
  note?: string;
}

/**
 * Every agent Shipwake knows. Adding one is one row. Sources: agentskills.io client implementation guide, Claude Code
 * skills docs, vercel-labs/skills src/agents/definitions.ts.
 */
export const AGENTS: AgentDef[] = [
  {
    id: "claude",
    name: "Claude Code",
    commands: ["claude"],
    dirs: [".claude"],
    vars: ["CLAUDE_CONFIG_DIR"],
    readsShared: false,
    skillsDir: ({ home, env }) => join(env.CLAUDE_CONFIG_DIR || join(home, ".claude"), "skills"),
  },
  { id: "codex", name: "Codex", commands: ["codex"], dirs: [".codex"], readsShared: true },
  { id: "gemini", name: "Gemini CLI", commands: ["gemini"], dirs: [".gemini"], readsShared: true },
  { id: "cursor", name: "Cursor", commands: ["cursor-agent", "cursor"], dirs: [".cursor"], readsShared: true },
  { id: "copilot", name: "GitHub Copilot", commands: ["copilot"], dirs: [".copilot"], readsShared: true },
  { id: "opencode", name: "OpenCode", commands: ["opencode"], dirs: [".config/opencode"], readsShared: true },
  { id: "amp", name: "Amp", commands: ["amp"], dirs: [".config/amp"], readsShared: true },
  { id: "goose", name: "Goose", commands: ["goose"], dirs: [".config/goose"], readsShared: true },
  { id: "windsurf", name: "Windsurf / Devin", commands: ["windsurf"], dirs: [".codeium/windsurf"], readsShared: true },
  { id: "cline", name: "Cline", commands: ["cline"], dirs: [".cline"], readsShared: true },
  {
    id: "kiro",
    name: "Kiro",
    commands: ["kiro-cli", "kiro"],
    dirs: [".kiro"],
    readsShared: true,
    note: "Kiro CLI 3.7.1 or newer",
  },
  { id: "droid", name: "Factory Droid", commands: ["droid"], dirs: [".factory"], readsShared: true },
  { id: "aider", name: "Aider", commands: ["aider"], dirs: [], readsShared: false, note: "no skills support" },
];

const sharedDir = (e: Env) => join(e.home, ".agents", "skills");

export const agentById = (id: string) => AGENTS.find((a) => a.id === id);

/** Agents found on this machine. `cliOnly`: only those whose command is on PATH (a usable agent, not leftovers). */
export function detectAgents(e: Env = defaultEnv(), { cliOnly = false } = {}): AgentDef[] {
  return AGENTS.filter(
    (a) =>
      a.commands.some((c) => which(c, e.env.PATH ?? "")) ||
      (!cliOnly && (a.dirs.some((d) => existsSync(join(e.home, d))) || (a.vars ?? []).some((v) => e.env[v]))),
  );
}

// ---------------------------------------------------------------- ownership

type Owner = "missing" | "link" | "marker" | "legacy" | "foreign";

/** Files of a folder, relative, sorted (the marker excluded). */
function files(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p, base));
    else if (relative(base, p) !== MARKER) out.push(relative(base, p));
  }
  return out.sort();
}

const LEGACY_FILES = new Set(["SKILL.md", join("references", "examples.md")]);

/**
 * A copy made by Shipwake 0.2.0 or older, before the marker existed: SKILL.md names this skill and Shipwake, and there
 * is no file Shipwake never shipped. Replacing it is the upgrade path; anything else is left alone.
 */
function isLegacyCopy(dir: string, name: string): boolean {
  try {
    const skill = readFileSync(join(dir, "SKILL.md"), "utf8");
    return (
      new RegExp(`^---\\r?\\nname: ${name}\\r?\\n`).test(skill) &&
      skill.includes("shipwake") &&
      files(dir).every((f) => LEGACY_FILES.has(f))
    );
  } catch {
    return false;
  }
}

/** Who owns `path` (a skill folder or link): nobody yet, Shipwake (link to the shared copy, marker, legacy copy), or someone else. */
export function owner(path: string, name: string, e: Env = defaultEnv()): Owner {
  let st;
  try {
    st = lstatSync(path);
  } catch {
    return "missing";
  }
  if (st.isSymbolicLink()) {
    let real: string;
    try {
      real = realpathSync(path);
    } catch {
      return "foreign"; // dangling: not ours to judge
    }
    const shared = join(sharedDir(e), name);
    if (existsSync(shared) && real === realpathSync(shared)) return "link";
    return existsSync(join(real, MARKER)) ? "marker" : "foreign";
  }
  if (!st.isDirectory()) return "foreign";
  if (existsSync(join(path, MARKER))) return "marker";
  return isLegacyCopy(path, name) ? "legacy" : "foreign";
}

const isOurs = (o: Owner) => o === "link" || o === "marker" || o === "legacy";

/** Same files with the same content as the bundled skill. */
function current(path: string, name: string): boolean {
  const src = join(SKILLS_DIR, name);
  try {
    const want = files(src);
    const have = files(path);
    return (
      want.length === have.length &&
      want.every((f, i) => f === have[i] && readFileSync(join(src, f)).equals(readFileSync(join(path, f))))
    );
  } catch {
    return false;
  }
}

const isLink = (p: string) => {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
};

function remove(path: string) {
  if (isLink(path)) unlinkSync(path);
  else rmSync(path, { recursive: true, force: true });
}

/** Write a real copy with the marker: into a temporary sibling first, so a failure never leaves half a skill. */
function writeCopy(dest: string, name: string) {
  const tmp = join(dirname(dest), `.${name}.shipwake-tmp`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(join(SKILLS_DIR, name), tmp, { recursive: true });
  const marker = { name, version: VERSION, source: join(SKILLS_DIR, name) };
  writeFileSync(join(tmp, MARKER), JSON.stringify(marker, null, 2) + "\n");
  if (existsSync(dest) || isLink(dest)) remove(dest);
  renameSync(tmp, dest);
}

// ---------------------------------------------------------------- targets

interface Target {
  kind: "shared" | "agent" | "custom";
  id: string;
  name: string;
  dir: string;
  mode: "copy" | "link";
}

export interface SkillsOptions {
  agents?: string[];
  dirs?: string[];
  copy?: boolean;
}

/** Resolve ~ and relative paths of --skills-dir. */
export function expandDir(p: string, home = homedir()): string {
  return resolve(p === "~" ? home : p.startsWith("~/") ? join(home, p.slice(2)) : p);
}

/** Where the skills go: the shared copy, a link for each agent that needs one, and the owner's own folders. */
export function targets(opts: SkillsOptions = {}, e: Env = defaultEnv()): Target[] {
  const out: Target[] = [
    { kind: "shared", id: "shared", name: "shared (~/.agents/skills)", dir: sharedDir(e), mode: "copy" },
  ];
  const mode = opts.copy ? "copy" : "link";
  const wanted = new Set([...detectAgents(e).map((a) => a.id), ...(opts.agents ?? [])]);
  for (const a of AGENTS) {
    if (wanted.has(a.id) && a.skillsDir) out.push({ kind: "agent", id: a.id, name: a.name, dir: a.skillsDir(e), mode });
  }
  for (const d of opts.dirs ?? []) out.push({ kind: "custom", id: "custom", name: d, dir: expandDir(d, e.home), mode });
  // one target per folder (a custom folder may be an agent's or the shared one)
  const seen = new Set<string>();
  return out.filter((t) => !seen.has(resolve(t.dir)) && !!seen.add(resolve(t.dir)));
}

/** How each detected (or requested) agent gets the skills, for the CLI and the setup page. */
function agentsSummary(opts: SkillsOptions, e: Env) {
  const wanted = new Set(opts.agents ?? []);
  const found = new Set(detectAgents(e).map((a) => a.id));
  return AGENTS.filter((a) => found.has(a.id) || wanted.has(a.id)).map((a) => ({
    id: a.id,
    name: a.name,
    how: a.readsShared
      ? `reads ${sharedDir(e)}`
      : a.skillsDir
        ? `${opts.copy ? "copy" : "link"} in ${a.skillsDir(e)}`
        : (a.note ?? "no skills support"),
  }));
}

const notOurs = `not installed by Shipwake (no ${MARKER}); move it away and run shipwake skills install again`;

export function installSkills(opts: SkillsOptions = {}, e: Env = defaultEnv()): InstallResult {
  const result: InstallResult = { installed: [], conflicts: [], agents: agentsSummary(opts, e) };
  const [shared, ...others] = targets(opts, e);
  for (const name of SKILLS) {
    const src = join(shared.dir, name);
    const o = owner(src, name, e);
    if (o === "foreign") {
      result.conflicts.push({ skill: name, path: src, reason: notOurs });
      continue; // links would point at someone else's folder
    }
    writeCopy(src, name);
    result.installed.push({
      skill: name,
      path: src,
      how: "copy",
      ...(o === "legacy" ? { replaced: "legacy" as const } : {}),
    });
    for (const t of others) {
      const dest = join(t.dir, name);
      const d = owner(dest, name, e);
      if (!isOurs(d) && d !== "missing") {
        result.conflicts.push({ skill: name, path: dest, reason: notOurs });
        continue;
      }
      const replaced = d === "legacy" ? { replaced: "legacy" as const } : {};
      if (t.mode === "link") {
        try {
          mkdirSync(t.dir, { recursive: true });
          if (d !== "missing") remove(dest);
          symlinkSync(src, dest, "dir");
          result.installed.push({ skill: name, path: dest, how: "link", ...replaced });
          continue;
        } catch {
          // no symlinks here (permissions, file system): copy instead
        }
      }
      writeCopy(dest, name);
      result.installed.push({ skill: name, path: dest, how: "copy", ...replaced });
    }
  }
  return result;
}

type SkillState = "current" | "outdated" | "missing" | "foreign";

export function skillsStatus(opts: SkillsOptions = {}, e: Env = defaultEnv()): SkillsStatus {
  const list = targets(opts, e).map((t) => {
    const skills: Record<string, SkillState> = {};
    for (const name of SKILLS) {
      const p = join(t.dir, name);
      const o = owner(p, name, e);
      skills[name] =
        o === "missing" ? "missing" : o === "foreign" ? "foreign" : current(p, name) ? "current" : "outdated";
    }
    return { ...t, skills };
  });
  const conflicts = list.flatMap((t) =>
    Object.entries(t.skills)
      .filter(([, s]) => s === "foreign")
      .map(([skill]) => ({ skill, path: join(t.dir, skill) })),
  );
  return {
    ok: list.every((t) => Object.values(t.skills).every((s) => s === "current")),
    shared_dir: sharedDir(e),
    agents: agentsSummary(opts, e),
    targets: list,
    conflicts,
  };
}

/** True when Shipwake's skills are installed anywhere (so an update refreshes them). */
export function skillsPresent(opts: SkillsOptions = {}, e: Env = defaultEnv()): boolean {
  return targets(opts, e).some((t) => SKILLS.some((name) => isOurs(owner(join(t.dir, name), name, e))));
}

/** Remove Shipwake's skills: links and marked (or legacy) copies, in every known folder. Others are left and reported. */
export function uninstallSkills(
  opts: SkillsOptions = {},
  e: Env = defaultEnv(),
): { removed: string[]; kept: { path: string; reason: string }[] } {
  const removed: string[] = [];
  const kept: { path: string; reason: string }[] = [];
  // every agent folder, detected or not, so an agent uninstalled since still gets cleaned; links before the shared copy
  const shared = resolve(sharedDir(e));
  const agentDirs = AGENTS.flatMap((a) => (a.skillsDir ? [a.skillsDir(e)] : []));
  const dirs = new Set([...agentDirs, ...(opts.dirs ?? []).map((d) => expandDir(d, e.home))].map((d) => resolve(d)));
  dirs.delete(shared);
  for (const dir of [...dirs, shared]) {
    for (const name of SKILLS) {
      const p = join(dir, name);
      const o = owner(p, name, e);
      if (o === "missing") continue;
      if (o === "foreign") {
        kept.push({ path: p, reason: `not installed by Shipwake (no ${MARKER})` });
        continue;
      }
      remove(p);
      removed.push(p);
    }
  }
  return { removed, kept };
}
