// Paths (XDG) and the config file ~/.config/devlog/config.toml.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { NETWORK_SETTINGS, type NetworkSetting } from "./network.ts";
import { parseToml, tomlValue } from "./toml.ts";

export const DEFAULT_BRANCHES = ["main", "master", "staging", "develop", "production"];
export const DEFAULT_PORT = 8790;

export interface Config {
  github_user: string; // whose work to read; also the gh account used for API calls
  owner_login: string; // Tailscale login of the owner (full access from the web UI)
  others: "read" | "none"; // other tailnet users
  port: number;
  branches: string[];
  exclude_owners: string[];
  exclude_repos: string[]; // glob patterns on owner/name
  include_repos: string[]; // owner/name, added to the discovered ones
  setup_done: boolean;
  update_check: boolean;
  channel: "release" | "dev"; // release: follow vX.Y.Z tags; dev: stay on the branch (devlog itself never moves it)
  skills_agents: string[]; // agents to install skills for even when not detected (devlog skills install --agent)
  skills_dirs: string[]; // extra skills folders (devlog skills install --skills-dir)
  skills_copy: boolean; // copies instead of symlinks (devlog skills install --copy)
  network: NetworkSetting; // auto: Tailscale when it runs, else local only; local: 127.0.0.1 only; tailscale: required
}

export function defaultConfig(): Config {
  return {
    github_user: "", owner_login: "", others: "read", port: DEFAULT_PORT, branches: [...DEFAULT_BRANCHES],
    exclude_owners: [], exclude_repos: [], include_repos: [], setup_done: false, update_check: true, channel: "release", network: "auto",
    skills_agents: [], skills_dirs: [], skills_copy: false,
  };
}

const env = process.env;
export const configDir = () => join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "devlog");
export const dataDir = () => join(env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "devlog");
export const configPath = () => env.DEVLOG_CONFIG || join(configDir(), "config.toml");
export const dbPath = () => env.DEVLOG_DB || join(dataDir(), "devlog.db");
export const demoDbPath = () => join(dataDir(), "demo.db");

export function loadConfig(path = configPath()): Config {
  const cfg = defaultConfig();
  if (!existsSync(path)) return cfg;
  const data = parseToml(readFileSync(path, "utf8"));
  for (const key of Object.keys(cfg) as (keyof Config)[]) {
    if (key in data && typeof data[key] === typeof cfg[key]) (cfg as any)[key] = data[key];
  }
  if (cfg.channel !== "dev") cfg.channel = "release";
  if (!NETWORK_SETTINGS.includes(cfg.network)) cfg.network = "auto";
  return cfg;
}

export function saveConfig(cfg: Config, path = configPath()): string {
  mkdirSync(dirname(path), { recursive: true });
  const lines = ["# devlog configuration. Edit here or in the web UI (Settings).", ""];
  for (const [key, value] of Object.entries(cfg)) lines.push(`${key} = ${tomlValue(value)}`);
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, lines.join("\n") + "\n");
  renameSync(tmp, path);
  return path;
}

/** Skills install options saved in the config. */
export const skillsOptions = (cfg: Config) => ({ agents: cfg.skills_agents, dirs: cfg.skills_dirs, copy: cfg.skills_copy });
