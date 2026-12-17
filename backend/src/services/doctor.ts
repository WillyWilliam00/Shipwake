// Environment checks for `shipwake doctor` and the setup page. Every failed check says how to fix it and whether the
// fix needs the human (logins, installs) or an agent can run it.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Check, NetworkSetting } from "@shipwake/shared";
import { closeDb, openDb, pendingMigrations } from "../db/client.ts";
import { ghAccounts } from "../github/gh.ts";
import { configPath, dbPath, DEFAULT_PORT, loadConfig, skillsOptions } from "../system/config.ts";
import { linkStatus } from "../system/link.ts";
import { describeNetwork, resolveNetwork } from "../system/network.ts";
import { appDir } from "../system/install.ts";
import { BUNDLED, ROOT } from "../system/paths.ts";
import { compareVersions, versionInfo, type VersionInfo } from "../system/release.ts";
import { detectAgents, skillsStatus } from "../system/skills.ts";
import { ipv4, tailscaleCli } from "../system/tailscale.ts";
import { which } from "../system/which.ts";
import { splitCandidates } from "./edit.ts";
import { awaitingApproval } from "./repos.ts";

const MIN_NODE = "22.16.0";

const check = (
  id: string,
  ok: boolean,
  detail: string,
  fix: string,
  needs: "human" | "agent",
  required = true,
): Check => ({
  id,
  ok,
  detail,
  fix: ok ? null : fix,
  needs: ok ? null : needs,
  required,
});

const mac = process.platform === "darwin";

/** Machine requirements (setup page, step 1). */
export function requirements(network: NetworkSetting = loadConfig().network): Check[] {
  const node = process.versions.node;
  const out = [
    check(
      "node",
      compareVersions(node, MIN_NODE) >= 0,
      `Node.js ${node}`,
      `install Node.js ${MIN_NODE} or newer: https://nodejs.org/`,
      "human",
    ),
  ];
  const gh = which("gh");
  out.push(
    check(
      "gh",
      !!gh,
      gh ?? "GitHub CLI (gh) not found",
      mac ? "brew install gh" : "install gh: https://github.com/cli/cli#installation",
      "human",
    ),
  );
  const logged = gh
    ? ghAccounts()
        .filter((a) => a.state === "success")
        .map((a) => a.login)
    : [];
  out.push(
    check("gh_login", logged.length > 0, logged.join(", ") || "no GitHub account logged in", "gh auth login", "human"),
  );
  out.push(tailscaleCheck(network));
  const clis = detectAgents(undefined, { cliOnly: true })
    .filter((a) => a.readsShared || a.skillsDirs)
    .map((a) => a.name);
  out.push(
    check(
      "agent",
      clis.length > 0,
      clis.join(", ") || "no coding agent with skills found (Claude Code, Codex, Gemini CLI, Cursor, …)",
      "install Claude Code (https://claude.com/claude-code) or Codex (https://developers.openai.com/codex)",
      "human",
    ),
  );
  return out;
}

/** Tailscale is optional unless the config requires it (network = "tailscale"): it adds access from other devices. */
export function tailscaleCheck(setting: NetworkSetting, ip: () => string = ipv4): Check {
  let addr: string | null = null;
  let detail = "";
  try {
    addr = ip();
  } catch (e) {
    detail = (e as Error).message;
  }
  if (setting === "local") {
    const ignored = addr ? ` (Tailscale IP ${addr} is ignored)` : "";
    return check(
      "tailscale",
      true,
      `not used: network = "local", Shipwake is reachable from this machine only${ignored}`,
      "",
      "human",
      false,
    );
  }
  return check(
    "tailscale",
    !!addr,
    addr
      ? `Tailscale IP ${addr}: Shipwake is reachable from your other devices`
      : `${detail}. Optional: without it Shipwake works from this machine only (http://localhost); with it, also from your other devices`,
    tailscaleCli()
      ? "sudo tailscale up   # then log in from the URL it prints"
      : "install Tailscale: https://tailscale.com/download",
    "human",
    setting === "tailscale",
  );
}

/**
 * Things in the data that need a decision (warnings: Shipwake works without them). Read-only: the database is opened
 * without migrating; an older schema is reported as such.
 */
export function dataChecks(path: string): Check[] {
  const db = openDb(path, { migrate: false });
  try {
    if (pendingMigrations(db).length) {
      return [
        check("schema", false, "the database schema is older than this Shipwake", "shipwake migrate", "agent", false),
      ];
    }
    const repos = awaitingApproval(db);
    const split = splitCandidates(db);
    return [
      check(
        "repos",
        !repos.length,
        repos.length
          ? `new repositories awaiting approval: ${repos.map((r) => `${r.name} (${r.prs} PRs, ${r.commits} commits)`).join(", ")}`
          : "no repository awaiting approval",
        "ask the owner, then shipwake repos approve OWNER/NAME or shipwake repos exclude OWNER/NAME (or Settings › Repositories)",
        "human",
        false,
      ),
      check(
        "tickets",
        !split.length,
        split.length
          ? `${split.length} task(s) hold several tickets in one: ${split.map((t) => `${t.id} (${t.ticket})`).join(", ")}`
          : "one ticket per task",
        split[0]
          ? `shipwake task split ${split[0].id}   (shipwake task split lists them all), then refine each task with shipwake task edit`
          : "",
        "agent",
        false,
      ),
    ];
  } finally {
    closeDb(db);
  }
}

export interface DoctorResult {
  ok: boolean;
  version: VersionInfo;
  checks: Check[];
  next: { id: string; fix: string; needs: string } | null;
}

export function doctor(): DoctorResult {
  const cfgFile = configPath();
  const cfg = existsSync(cfgFile) ? loadConfig(cfgFile) : null;
  const checks = requirements(cfg?.network ?? "auto");
  checks.push(
    check(
      "config",
      !!cfg?.github_user && !!cfg.setup_done,
      cfg
        ? `${cfgFile}${cfg.github_user ? ` (GitHub user ${cfg.github_user})` : " (no GitHub user yet)"}${cfg.setup_done ? "" : ", setup not finished"}`
        : `${cfgFile} missing`,
      "shipwake start and finish the setup page, or ask the human for the choices and run shipwake init",
      "agent",
    ),
  );
  const setting = cfg?.network ?? "auto";
  let mode: string;
  try {
    mode = describeNetwork(resolveNetwork(setting), cfg?.port ?? DEFAULT_PORT);
  } catch (e) {
    mode = `${(e as Error).message}, but network = "tailscale" requires it`;
  }
  checks.push(
    check(
      "network",
      !mode.endsWith("requires it"),
      `${mode}; network = "${setting}"`,
      'sudo tailscale up, or set network = "auto" in the config to fall back to local only',
      "human",
      setting === "tailscale",
    ),
  );
  const version = versionInfo();
  checks.push(
    check(
      "version",
      true,
      BUNDLED
        ? `Shipwake ${version.label}; shipwake update --check looks for a newer release`
        : `Shipwake ${version.label}; update it with git pull`,
      "",
      "agent",
      false,
    ),
  );
  const db = dbPath();
  checks.push(
    check(
      "db",
      existsSync(db),
      existsSync(db) ? db : `${db} does not exist yet`,
      "shipwake start (or shipwake migrate)",
      "agent",
    ),
  );
  if (existsSync(db)) checks.push(...dataChecks(db));
  const link = linkStatus();
  const installed = !!appDir();
  checks.push(
    check(
      "link",
      !installed || (link.linked && link.on_path),
      !BUNDLED
        ? "development build: run it with npm run shipwake"
        : !installed
          ? `not installed by install.sh (${ROOT}): put its bin/ on PATH yourself, or let mise do it`
          : link.linked
            ? link.on_path
              ? `${link.path} -> this release`
              : `${link.path} linked, but ~/.local/bin is not on PATH`
            : `${link.path} ${link.target ? `points elsewhere (${link.target})` : "missing"}`,
      link.linked
        ? "add ~/.local/bin to PATH in your shell profile"
        : "install Shipwake again: curl -fsSL https://github.com/WillyWilliam00/Shipwake/releases/latest/download/install.sh | sh",
      "human",
    ),
  );
  const skills = skillsStatus(cfg ? skillsOptions(cfg) : {});
  const bad = skills.targets.flatMap((t) =>
    Object.entries(t.skills)
      .filter(([, s]) => s !== "current")
      .map(([n, s]) => `${join(t.dir, n)} ${s === "foreign" ? "is not Shipwake's (left alone)" : s}`),
  );
  checks.push(
    check(
      "skills",
      skills.ok,
      skills.ok
        ? `current in ${skills.targets.map((t) => t.dir).join(", ")}; agents: ${skills.agents.map((a) => a.name).join(", ") || "none detected"}`
        : bad.join("; "),
      skills.conflicts.length
        ? `move away ${skills.conflicts.map((c) => c.path).join(", ")} (not made by Shipwake), then shipwake skills install`
        : "shipwake skills install",
      skills.conflicts.length ? "human" : "agent",
    ),
  );
  const failed = checks.filter((c) => !c.ok && c.required);
  // humans first: an agent cannot get past a missing login
  const next = failed.find((c) => c.needs === "human") ?? failed[0];
  return {
    ok: !failed.length,
    version,
    checks,
    next: next ? { id: next.id, fix: next.fix ?? "", needs: next.needs ?? "agent" } : null,
  };
}
