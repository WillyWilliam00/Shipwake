// Paths (XDG) and the config file ~/.config/devlog/config.toml.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { configSchema, type Config } from "@devlog/shared";
import { parse, stringify } from "smol-toml";

const DEFAULT_BRANCHES = ["main", "master", "staging", "develop", "production"];
export const DEFAULT_PORT = 8790;

export function defaultConfig(): Config {
  return {
    github_user: "",
    owner_login: "",
    others: "read",
    port: DEFAULT_PORT,
    branches: [...DEFAULT_BRANCHES],
    exclude_owners: [],
    exclude_repos: [],
    include_repos: [],
    setup_done: false,
    update_check: true,
    channel: "release",
    skills_agents: [],
    skills_dirs: [],
    skills_copy: false,
    network: "auto",
  };
}

const env = process.env;
const configDir = () => join(env.XDG_CONFIG_HOME || join(homedir(), ".config"), "devlog");
export const dataDir = () => join(env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "devlog");
export const configPath = () => env.DEVLOG_CONFIG || join(configDir(), "config.toml");
export const dbPath = () => env.DEVLOG_DB || join(dataDir(), "devlog.db");
export const demoDbPath = () => join(dataDir(), "demo.db");

/** The config, with defaults for missing keys. A value of the wrong type is ignored (the default stays). */
export function loadConfig(path = configPath()): Config {
  const cfg = defaultConfig();
  if (!existsSync(path)) return cfg;
  const data = parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  const fields = configSchema.shape;
  const out: Record<string, unknown> = { ...cfg };
  for (const key of Object.keys(fields) as (keyof Config)[]) {
    const parsed = fields[key].safeParse(data[key]);
    if (parsed.success) out[key] = parsed.data;
  }
  return configSchema.parse(out);
}

/** Write the config atomically (temporary file, then rename). Returns its path. */
export function saveConfig(cfg: Config, path = configPath()): string {
  mkdirSync(dirname(path), { recursive: true });
  const body = stringify(configSchema.parse(cfg));
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, `# devlog configuration. Edit here or in the web UI (Settings).\n\n${body}\n`);
  renameSync(tmp, path);
  return path;
}

/** Skills install options saved in the config. */
export const skillsOptions = (cfg: Config) => ({
  agents: cfg.skills_agents,
  dirs: cfg.skills_dirs,
  copy: cfg.skills_copy,
});

const glob = (pattern: string) =>
  new RegExp(
    `^${pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".")}$`,
    "i",
  );

/** True when the config excludes `repo` (owner/name): its owner is excluded, or it matches an exclude_repos pattern. */
export function repoExcluded(repo: string, cfg: Pick<Config, "exclude_owners" | "exclude_repos">): boolean {
  const owner = (repo.split("/")[0] ?? "").toLowerCase();
  if (cfg.exclude_owners.some((o) => o.toLowerCase() === owner)) return true;
  return cfg.exclude_repos.some((p) => glob(p).test(repo));
}
