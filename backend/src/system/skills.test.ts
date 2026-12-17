// Installing the skills for every agent: shared copy with a marker, Claude Code link, custom folders, never touching
// others' folders. Everything happens in temporary homes.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tempDir } from "../test-helpers.ts";
import { SKILLS_DIR, VERSION } from "./paths.ts";
import {
  AGENTS,
  detectAgents,
  installSkills,
  MARKER,
  owner,
  SKILLS,
  skillsPresent,
  skillsStatus,
  targets,
  uninstallSkills,
  type Env,
} from "./skills.ts";

/** A temporary HOME with an empty PATH (plus the given commands). */
function sandbox({ claude = false, bins = [] as string[] } = {}): Env {
  const home = tempDir("shipwake-home-");
  const bin = join(home, "bin");
  mkdirSync(bin);
  for (const b of bins) writeFileSync(join(bin, b), "#!/bin/sh\n", { mode: 0o755 });
  if (claude) mkdirSync(join(home, ".claude"));
  return { home, env: { PATH: bin } };
}

const lstatSafe = (p: string) => {
  try {
    return lstatSync(p);
  } catch {
    return null;
  }
};

describe("skills installer", () => {
  it("has one row per agent; Claude Code is the only one needing its own folder", () => {
    expect(new Set(AGENTS.map((a) => a.id)).size).toBe(AGENTS.length);
    expect(AGENTS.filter((a) => a.skillsDir).map((a) => a.id)).toEqual(["claude"]);
    for (const id of [
      "codex",
      "gemini",
      "cursor",
      "copilot",
      "opencode",
      "amp",
      "goose",
      "windsurf",
      "cline",
      "kiro",
      "droid",
    ]) {
      expect(AGENTS.find((a) => a.id === id)?.readsShared).toBe(true);
    }
    expect(AGENTS.find((a) => a.id === "aider")?.readsShared).toBe(false);
  });

  it("detects agents by command on PATH, home folder or variable", () => {
    const e = sandbox({ bins: ["codex", "gemini"] });
    mkdirSync(join(e.home, ".config", "opencode"), { recursive: true });
    expect(detectAgents(e).map((a) => a.id)).toEqual(["codex", "gemini", "opencode"]);
    expect(detectAgents(e, { cliOnly: true }).map((a) => a.id)).toEqual(["codex", "gemini"]);
    const cfgDir = join(e.home, "claude-config");
    const withVar = { ...e, env: { ...e.env, CLAUDE_CONFIG_DIR: cfgDir } };
    expect(detectAgents(withVar)[0]?.id).toBe("claude");
    expect(targets({}, withVar).find((x) => x.id === "claude")?.dir).toBe(join(cfgDir, "skills"));
  });

  it("writes a real copy with a marker in ~/.agents/skills and a symlink for Claude Code", () => {
    const e = sandbox({ claude: true, bins: ["codex"] });
    const r = installSkills({}, e);
    expect(r.conflicts).toEqual([]);
    for (const name of SKILLS) {
      const shared = join(e.home, ".agents", "skills", name);
      expect(lstatSync(shared).isDirectory() && !lstatSync(shared).isSymbolicLink()).toBe(true);
      expect(readFileSync(join(shared, "SKILL.md"), "utf8")).toBe(
        readFileSync(join(SKILLS_DIR, name, "SKILL.md"), "utf8"),
      );
      expect(JSON.parse(readFileSync(join(shared, MARKER), "utf8"))).toMatchObject({
        version: VERSION,
        source: join(SKILLS_DIR, name),
      });
      const link = join(e.home, ".claude", "skills", name);
      expect(lstatSync(link).isSymbolicLink()).toBe(true);
      expect(readlinkSync(link)).toBe(shared);
    }
    expect(r.agents.map((a) => [a.id, a.how])).toEqual([
      ["claude", `link in ${join(e.home, ".claude", "skills")}`],
      ["codex", `reads ${join(e.home, ".agents", "skills")}`],
    ]);
    const s = skillsStatus({}, e);
    expect(s.ok).toBe(true);
    expect(s.targets.map((x) => x.kind)).toEqual(["shared", "agent"]);
    expect(installSkills({}, e).conflicts).toEqual([]);
    expect(skillsStatus({}, e).ok).toBe(true);
  });

  it("writes only the shared copy without Claude Code; --agent claude adds the link anyway", () => {
    const e = sandbox();
    installSkills({}, e);
    expect(existsSync(join(e.home, ".agents", "skills", "shipwake-record", MARKER))).toBe(true);
    expect(existsSync(join(e.home, ".claude"))).toBe(false);
    installSkills({ agents: ["claude"] }, e);
    expect(lstatSync(join(e.home, ".claude", "skills", "shipwake-record")).isSymbolicLink()).toBe(true);
  });

  it("copies with --copy and installs into custom folders too", () => {
    const e = sandbox({ claude: true });
    const custom = join(e.home, "my-agent", "skills");
    installSkills({ copy: true, dirs: [custom] }, e);
    for (const dir of [join(e.home, ".claude", "skills"), custom]) {
      const p = join(dir, "shipwake-recall");
      expect(lstatSync(p).isSymbolicLink()).toBe(false);
      expect(existsSync(join(p, MARKER))).toBe(true);
    }
    installSkills({ dirs: ["~/my-agent/skills"] }, e); // ~ is the home; replaces our own copy with a link
    expect(lstatSync(join(custom, "shipwake-recall")).isSymbolicLink()).toBe(true);
    expect(skillsStatus({ dirs: [custom] }, e).ok).toBe(true);
  });

  it("never overwrites or deletes folders without Shipwake's marker, only reports them", () => {
    const e = sandbox({ claude: true });
    const mine = join(e.home, ".claude", "skills", "shipwake-record");
    mkdirSync(mine, { recursive: true });
    writeFileSync(join(mine, "SKILL.md"), "---\nname: shipwake-record\n---\nmy own version\n");
    writeFileSync(join(mine, "notes.txt"), "mine\n");
    const sharedMine = join(e.home, ".agents", "skills", "shipwake-recall");
    mkdirSync(sharedMine, { recursive: true });
    writeFileSync(join(sharedMine, "SKILL.md"), "someone else's skill\n");
    const r = installSkills({}, e);
    expect(r.conflicts.map((c) => c.path).sort()).toEqual([mine, sharedMine].sort());
    expect(readFileSync(join(mine, "notes.txt"), "utf8")).toBe("mine\n");
    expect(readFileSync(join(sharedMine, "SKILL.md"), "utf8")).toBe("someone else's skill\n");
    expect(existsSync(join(e.home, ".agents", "skills", "shipwake-record", MARKER))).toBe(true);
    expect(existsSync(join(e.home, ".claude", "skills", "shipwake-recall"))).toBe(false);
    const s = skillsStatus({}, e);
    expect(s.ok).toBe(false);
    expect(s.conflicts.map((c) => c.path).sort()).toEqual([mine, sharedMine].sort());
    const u = uninstallSkills({}, e);
    expect(existsSync(join(mine, "notes.txt")) && existsSync(join(sharedMine, "SKILL.md"))).toBe(true);
    expect(u.kept.map((k) => k.path).sort()).toEqual([mine, sharedMine].sort());
    const elsewhere = join(e.home, "elsewhere");
    mkdirSync(elsewhere);
    rmSync(mine, { recursive: true });
    symlinkSync(elsewhere, mine);
    expect(owner(mine, "shipwake-record", e)).toBe("foreign");
  });

  it("recognizes and upgrades copies made by Shipwake 0.2.0 (no marker)", () => {
    const e = sandbox({ claude: true });
    for (const dir of [join(e.home, ".claude", "skills"), join(e.home, ".agents", "skills")]) {
      for (const name of SKILLS) {
        mkdirSync(join(dir, name, "references"), { recursive: true });
        writeFileSync(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: an older shipwake skill\n---\n`);
        if (name === "shipwake-record") writeFileSync(join(dir, name, "references", "examples.md"), "old\n");
      }
    }
    expect(owner(join(e.home, ".claude", "skills", "shipwake-record"), "shipwake-record", e)).toBe("legacy");
    expect(skillsPresent({}, e)).toBe(true);
    expect(skillsStatus({}, e).targets[0].skills["shipwake-record"]).toBe("outdated");
    const r = installSkills({}, e);
    expect(r.conflicts).toEqual([]);
    expect(r.installed.filter((i) => i.replaced === "legacy")).toHaveLength(4);
    expect(skillsStatus({}, e).ok).toBe(true);
  });

  it("uninstalls links and marked copies until nothing of Shipwake is left; refreshes outdated copies", () => {
    const e = sandbox({ claude: true });
    const custom = join(e.home, "custom");
    installSkills({ dirs: [custom] }, e);
    expect(skillsPresent({ dirs: [custom] }, e)).toBe(true);
    const u = uninstallSkills({ dirs: [custom] }, e);
    expect(u.removed).toHaveLength(6);
    expect(u.kept).toEqual([]);
    expect(skillsPresent({ dirs: [custom] }, e)).toBe(false);
    for (const dir of [join(e.home, ".claude", "skills"), join(e.home, ".agents", "skills"), custom]) {
      for (const name of SKILLS) expect(lstatSafe(join(dir, name))).toBeNull();
    }
    installSkills({}, e);
    writeFileSync(join(e.home, ".agents", "skills", "shipwake-recall", "SKILL.md"), "old text\n");
    expect(skillsStatus({}, e).targets[0].skills["shipwake-recall"]).toBe("outdated");
    installSkills({}, e);
    expect(skillsStatus({}, e).ok).toBe(true);
  });
});
