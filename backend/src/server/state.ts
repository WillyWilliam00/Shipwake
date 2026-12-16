// What the API works with: the database, the config (in memory in demo mode), how callers are identified, and the
// collection started from the web UI.
import { spawn } from "node:child_process";
import { join } from "node:path";
import type { CollectJob, Config, DiscoveredRepo, Role, Who } from "@devlog/shared";
import { collectResultSchema, discoveredRepoSchema } from "@devlog/shared";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { syncRepos } from "../services/repos.ts";
import { DevlogError } from "../services/errors.ts";
import { configPath, defaultConfig, loadConfig, saveConfig } from "../system/config.ts";
import { VERSION } from "../system/paths.ts";
import { versionInfo, type VersionInfo } from "../system/release.ts";
import { cachedWhois, decide, isLoopback, LOCAL_WHO, type Identity } from "../system/tailscale.ts";

/** Runs the devlog CLI in a child process (long gh calls must not block the server); stderr lines go to `onLine`. */
export type CliRunner = (args: string[], onLine?: (line: string) => void) => Promise<string>;

const CLI_MAIN = join(import.meta.dirname, "..", "cli", "main.ts");

export interface StateOptions {
  db: Db;
  /** The database file, passed to the CLI child processes. */
  dbFile: string;
  cfgFile?: string;
  /** Demo mode: invented config in memory, nothing real is read or written but the demo database. */
  demo?: boolean;
  /** local: only loopback, always the owner, no whois. */
  network: "local" | "tailscale";
  /** Host header names the server answers to; null accepts any (tests). */
  hosts?: Set<string> | null;
  urls?: string[];
  whois?: (ip: string) => Identity;
  runCli?: CliRunner;
}

function spawnCli(dbFile: string, cfgFile: string): CliRunner {
  return (args, onLine) =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [...process.execArgv, CLI_MAIN, ...args, "--db", dbFile], {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, DEVLOG_CONFIG: cfgFile },
      });
      let out = "";
      let err = "";
      let buf = "";
      child.stdout.on("data", (d: Buffer) => (out += d.toString()));
      child.stderr.on("data", (d: Buffer) => {
        err += d.toString();
        buf += d.toString();
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        for (const l of lines) onLine?.(l);
      });
      child.on("close", (code) => {
        if (code === 0 || code === 3) return resolve(out);
        let message = err.trim() || `devlog ${args[0]} failed`;
        try {
          message = z.object({ error: z.string() }).parse(JSON.parse(out)).error;
        } catch {
          // not a JSON error
        }
        reject(new DevlogError("upstream", message));
      });
    });
}

const idleJob = (): CollectJob => ({
  running: false,
  since: null,
  repos_done: 0,
  current: null,
  errors: [],
  result: null,
});

export class AppState {
  readonly db: Db;
  readonly demo: boolean;
  readonly network: "local" | "tailscale";
  readonly hosts: Set<string> | null;
  readonly urls: string[];
  /** What this process runs, read once: an update changes the files, not this process. */
  readonly version: VersionInfo;
  job: CollectJob = idleJob();
  private readonly cfgFile: string;
  private readonly whois: (ip: string) => Identity;
  private readonly runCli: CliRunner;
  private demoConfig: Config = {
    ...defaultConfig(),
    github_user: "alex-at-northwind",
    setup_done: true,
    exclude_owners: ["some-oss"],
  };
  private readonly repoCache = new Map<string, { at: number; repos: DiscoveredRepo[] }>();

  constructor(opts: StateOptions) {
    this.db = opts.db;
    this.demo = !!opts.demo;
    this.network = opts.network;
    this.hosts = opts.hosts ?? null;
    this.urls = opts.urls ?? [];
    this.cfgFile = opts.cfgFile ?? configPath();
    this.whois = cachedWhois(60_000, opts.whois);
    this.runCli = opts.runCli ?? spawnCli(opts.dbFile, this.cfgFile);
    this.version = this.demo
      ? { version: VERSION, channel: "release", ref: `v${VERSION}`, release: true, label: `${VERSION} (release)` }
      : versionInfo(this.config().channel);
    this.syncRepos();
  }

  config(): Config {
    return this.demo ? structuredClone(this.demoConfig) : loadConfig(this.cfgFile);
  }

  /** Save a config changed by an action (demo mode keeps it in memory). */
  saveConfig(cfg: Config): void {
    if (this.demo) this.demoConfig = cfg;
    else saveConfig(cfg, this.cfgFile);
  }

  /** Apply the config's inclusions and exclusions to the repositories' approval state. */
  syncRepos(): void {
    syncRepos(this.db, this.config());
  }

  role(ip: string): [Role, Who] {
    // local mode listens on 127.0.0.1 only; refuse anything else anyway rather than ask tailscale about it
    if (this.network === "local") return isLoopback(ip) ? ["owner", LOCAL_WHO] : ["none", {}];
    const cfg = this.config();
    const [role, who] = decide(ip, { ownerLogin: cfg.owner_login, others: cfg.others, whois: this.whois });
    // demo mode touches nothing but the demo database, so every identified tailnet user may try every screen
    return this.demo && who.login ? ["owner", who] : [role, who];
  }

  /** Start `devlog collect --since <since>` in a child process; progress lines update the job. */
  startCollect(since: string): CollectJob {
    if (this.job.running) throw new DevlogError("conflict", "a collection is already running");
    const job: CollectJob = { ...idleJob(), running: true, since };
    this.job = job;
    this.runCli(["collect", "--since", since, "--json"], (line) => {
      const m = /^ {2}(\S+): \+/.exec(line);
      if (m) Object.assign(job, { current: m[1], repos_done: job.repos_done + 1 });
    })
      .then((out) => {
        job.result = collectResultSchema.parse(JSON.parse(out));
        job.errors = job.result.errors;
      })
      .catch((e: unknown) => job.errors.push({ repo: null, error: (e as Error).message }))
      .finally(() => (job.running = false));
    return job;
  }

  /** Repositories `user` worked on in the last `months` (GitHub search, cached 10 minutes). */
  async discover(user: string, months: number): Promise<DiscoveredRepo[]> {
    const key = `${user}:${months}`;
    const hit = this.repoCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.repos;
    const out = await this.runCli(["repos", "--github-user", user, "--months", String(months), "--all", "--json"]);
    const found = z.object({ repos: z.array(discoveredRepoSchema) }).parse(JSON.parse(out)).repos;
    this.repoCache.set(key, { at: Date.now(), repos: found });
    return found;
  }
}
