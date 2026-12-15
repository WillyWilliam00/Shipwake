// Installing the skills for every agent: shared copy with a marker, Claude Code link, custom folders, never touching others' folders.
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { SKILLS_DIR, VERSION } from "../src/paths.ts";
import { AGENTS, detectAgents, installSkills, MARKER, owner, SKILLS, skillsPresent, skillsStatus, targets, uninstallSkills, type Env } from "../src/skills.ts";

/** A temporary HOME with an empty PATH; removed after the test. */
function sandbox(t: { after: (fn: () => void) => void }, { claude = false, bins = [] as string[] } = {}): Env {
  const home = mkdtempSync(join(tmpdir(), "devlog-home-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, "bin");
  mkdirSync(bin);
  for (const b of bins) writeFileSync(join(bin, b), "#!/bin/sh\n", { mode: 0o755 });
  if (claude) mkdirSync(join(home, ".claude"));
  return { home, env: { PATH: bin } };
}

test("the agent table: one row per agent, Claude Code is the only one needing its own folder", () => {
  assert.equal(new Set(AGENTS.map((a) => a.id)).size, AGENTS.length);
  assert.deepEqual(AGENTS.filter((a) => a.skillsDir).map((a) => a.id), ["claude"]);
  for (const id of ["codex", "gemini", "cursor", "copilot", "opencode", "amp", "goose", "windsurf", "cline", "kiro", "droid"]) {
    assert.equal(AGENTS.find((a) => a.id === id)?.readsShared, true, id);
  }
  assert.equal(AGENTS.find((a) => a.id === "aider")?.readsShared, false);
});

test("agents are detected by command on PATH, home folder or variable", (t) => {
  const e = sandbox(t, { bins: ["codex", "gemini"] });
  mkdirSync(join(e.home, ".config", "opencode"), { recursive: true });
  assert.deepEqual(detectAgents(e).map((a) => a.id), ["codex", "gemini", "opencode"]);
  assert.deepEqual(detectAgents(e, { cliOnly: true }).map((a) => a.id), ["codex", "gemini"]);
  const cfgDir = join(e.home, "claude-config");
  assert.deepEqual(detectAgents({ ...e, env: { ...e.env, CLAUDE_CONFIG_DIR: cfgDir } }).map((a) => a.id)[0], "claude");
  // $CLAUDE_CONFIG_DIR moves Claude Code's skills folder
  const claudeTarget = targets({}, { ...e, env: { ...e.env, CLAUDE_CONFIG_DIR: cfgDir } }).find((x) => x.id === "claude");
  assert.equal(claudeTarget?.dir, join(cfgDir, "skills"));
});

test("install: a real copy with a marker in ~/.agents/skills and a symlink for Claude Code", (t) => {
  const e = sandbox(t, { claude: true, bins: ["codex"] });
  const r = installSkills({}, e);
  assert.deepEqual(r.conflicts, []);
  for (const name of SKILLS) {
    const shared = join(e.home, ".agents", "skills", name);
    assert.ok(lstatSync(shared).isDirectory() && !lstatSync(shared).isSymbolicLink());
    assert.equal(readFileSync(join(shared, "SKILL.md"), "utf8"), readFileSync(join(SKILLS_DIR, name, "SKILL.md"), "utf8"));
    const marker = JSON.parse(readFileSync(join(shared, MARKER), "utf8"));
    assert.equal(marker.version, VERSION);
    assert.equal(marker.source, join(SKILLS_DIR, name));
    const link = join(e.home, ".claude", "skills", name);
    assert.ok(lstatSync(link).isSymbolicLink());
    assert.equal(readlinkSync(link), shared);
  }
  assert.deepEqual(r.agents.map((a) => [a.id, a.how]), [["claude", `link in ${join(e.home, ".claude", "skills")}`], ["codex", `reads ${join(e.home, ".agents", "skills")}`]]);
  const s = skillsStatus({}, e);
  assert.equal(s.ok, true);
  assert.deepEqual(s.targets.map((x) => x.kind), ["shared", "agent"]);
  // installing again is idempotent
  assert.deepEqual(installSkills({}, e).conflicts, []);
  assert.equal(skillsStatus({}, e).ok, true);
});

test("without Claude Code only the shared copy is written; --agent claude adds the link anyway", (t) => {
  const e = sandbox(t);
  installSkills({}, e);
  assert.ok(existsSync(join(e.home, ".agents", "skills", "devlog-record", MARKER)));
  assert.ok(!existsSync(join(e.home, ".claude")));
  installSkills({ agents: ["claude"] }, e);
  assert.ok(lstatSync(join(e.home, ".claude", "skills", "devlog-record")).isSymbolicLink());
});

test("--copy writes real copies, custom folders get the skills too", (t) => {
  const e = sandbox(t, { claude: true });
  const custom = join(e.home, "my-agent", "skills");
  installSkills({ copy: true, dirs: [custom] }, e);
  for (const dir of [join(e.home, ".claude", "skills"), custom]) {
    const p = join(dir, "devlog-recall");
    assert.ok(!lstatSync(p).isSymbolicLink(), p);
    assert.ok(existsSync(join(p, MARKER)));
  }
  installSkills({ dirs: ["~/my-agent/skills"] }, e); // ~ is the home; replaces our own copy with a link
  assert.ok(lstatSync(join(custom, "devlog-recall")).isSymbolicLink());
  assert.equal(skillsStatus({ dirs: [custom] }, e).ok, true);
});

test("folders without devlog's marker are never overwritten or deleted, only reported", (t) => {
  const e = sandbox(t, { claude: true });
  const mine = join(e.home, ".claude", "skills", "devlog-record");
  mkdirSync(mine, { recursive: true });
  writeFileSync(join(mine, "SKILL.md"), "---\nname: devlog-record\n---\nmy own version\n");
  writeFileSync(join(mine, "notes.txt"), "mine\n");
  const sharedMine = join(e.home, ".agents", "skills", "devlog-recall");
  mkdirSync(sharedMine, { recursive: true });
  writeFileSync(join(sharedMine, "SKILL.md"), "someone else's skill\n");

  const r = installSkills({}, e);
  assert.deepEqual(r.conflicts.map((c) => c.path).sort(), [mine, sharedMine].sort());
  assert.equal(readFileSync(join(mine, "notes.txt"), "utf8"), "mine\n");
  assert.equal(readFileSync(join(sharedMine, "SKILL.md"), "utf8"), "someone else's skill\n");
  // the other skill went in normally, and no link points at the foreign shared folder
  assert.ok(existsSync(join(e.home, ".agents", "skills", "devlog-record", MARKER)));
  assert.ok(!existsSync(join(e.home, ".claude", "skills", "devlog-recall")));
  const s = skillsStatus({}, e);
  assert.equal(s.ok, false);
  assert.deepEqual(s.conflicts.map((c) => c.path).sort(), [mine, sharedMine].sort());

  const u = uninstallSkills({}, e);
  assert.ok(existsSync(join(mine, "notes.txt")) && existsSync(join(sharedMine, "SKILL.md")));
  assert.deepEqual(u.kept.map((k) => k.path).sort(), [mine, sharedMine].sort());
  // a symlink pointing somewhere else is someone else's too
  const elsewhere = join(e.home, "elsewhere");
  mkdirSync(elsewhere);
  rmSync(mine, { recursive: true });
  symlinkSync(elsewhere, mine);
  assert.equal(owner(mine, "devlog-record", e), "foreign");
});

test("copies made by devlog 0.2.0 (no marker) are recognized and upgraded", (t) => {
  const e = sandbox(t, { claude: true });
  for (const dir of [join(e.home, ".claude", "skills"), join(e.home, ".agents", "skills")]) {
    for (const name of SKILLS) {
      mkdirSync(join(dir, name, "references"), { recursive: true });
      writeFileSync(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: an older devlog skill\n---\n`);
      if (name === "devlog-record") writeFileSync(join(dir, name, "references", "examples.md"), "old\n");
    }
  }
  assert.equal(owner(join(e.home, ".claude", "skills", "devlog-record"), "devlog-record", e), "legacy");
  assert.equal(skillsPresent({}, e), true);
  assert.equal(skillsStatus({}, e).targets[0].skills["devlog-record"], "outdated");
  const r = installSkills({}, e);
  assert.deepEqual(r.conflicts, []);
  assert.equal(r.installed.filter((i) => i.replaced === "legacy").length, 4);
  assert.equal(skillsStatus({}, e).ok, true);
});

test("uninstall removes links and marked copies, then nothing is left of devlog", (t) => {
  const e = sandbox(t, { claude: true });
  const custom = join(e.home, "custom");
  installSkills({ dirs: [custom] }, e);
  assert.equal(skillsPresent({ dirs: [custom] }, e), true);
  const u = uninstallSkills({ dirs: [custom] }, e);
  assert.equal(u.removed.length, 6);
  assert.deepEqual(u.kept, []);
  assert.equal(skillsPresent({ dirs: [custom] }, e), false);
  for (const dir of [join(e.home, ".claude", "skills"), join(e.home, ".agents", "skills"), custom]) {
    for (const name of SKILLS) assert.ok(!existsSync(join(dir, name)) && !lstatSafe(join(dir, name)), join(dir, name));
  }
});

const lstatSafe = (p: string) => { try { return lstatSync(p); } catch { return null; } };

test("an outdated shared copy is reported and refreshed", (t) => {
  const e = sandbox(t);
  installSkills({}, e);
  writeFileSync(join(e.home, ".agents", "skills", "devlog-recall", "SKILL.md"), "old text\n");
  assert.equal(skillsStatus({}, e).targets[0].skills["devlog-recall"], "outdated");
  installSkills({}, e);
  assert.equal(skillsStatus({}, e).ok, true);
});

test("devlog skills install|status|uninstall from the command line, options saved in the config", (t) => {
  const e = sandbox(t, { claude: true });
  const launcher = join(import.meta.dirname, "..", "devlog");
  const env = { PATH: `${e.env.PATH}:${join(process.execPath, "..")}:/usr/bin:/bin`, HOME: e.home, XDG_CONFIG_HOME: join(e.home, ".config"), XDG_DATA_HOME: join(e.home, ".local", "share") };
  const run = (...args: string[]) => spawnSync(launcher, [...args, "--json"], { env, encoding: "utf8" });
  assert.equal(run("skills", "install", "--agent", "nope").status, 2);
  const custom = join(e.home, "extra");
  const inst = run("skills", "install", "--skills-dir", custom);
  assert.equal(inst.status, 0, inst.stderr + inst.stdout);
  assert.match(readFileSync(join(e.home, ".config", "devlog", "config.toml"), "utf8"), new RegExp(`skills_dirs = \\["${custom}"\\]`));
  const status = run("skills", "status");
  assert.equal(status.status, 0, status.stdout);
  assert.deepEqual(JSON.parse(status.stdout).targets.map((x: any) => x.kind), ["shared", "agent", "custom"]);
  assert.equal(run("skills", "uninstall").status, 0);
  assert.equal(run("skills", "status").status, 3);
});
