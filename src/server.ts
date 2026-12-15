// Web server: JSON API + static UI, bound to 127.0.0.1 and the Tailscale IPv4 only (never 0.0.0.0), or to
// 127.0.0.1 alone in local mode. No tokens: callers are identified with `tailscale whois`. Loopback and the
// owner's devices are the owner; other tailnet users are readers or refused (config `others`). In local mode
// only loopback can connect, and it is the owner. Writes reuse the CLI's code.
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize as normalizePath } from "node:path";
import { link, linkStatus } from "./agents.ts";
import { installSkills, skillsStatus } from "./skills.ts";
import { ghAccounts, queueCounts, repoExcluded, type DiscoveredRepo } from "./collect.ts";
import { configPath, defaultConfig, loadConfig, saveConfig, skillsOptions, type Config } from "./config.ts";
import { all, connect, transaction, type DB } from "./db.ts";
import { deleteLearning, editLearning, EditError } from "./edit.ts";
import { approveRepo, excludeRepo, listRepos, RepoError, syncRepos } from "./repos.ts";
import { requirements } from "./doctor.ts";
import { ROOT, VERSION, WEB_DIR } from "./paths.ts";
import * as queries from "./queries.ts";
import { search } from "./search.ts";
import { resolveNetwork, urlsFor, type Network } from "./network.ts";
import { cachedWhois, decide, isLoopback, type Who } from "./tailscale.ts";
import { ignoreTech, KINDS, listIgnored, listTechs, lookup, markReviewed, merge, TechError, unignoreTech } from "./techs.ts";
import { cachedCheck } from "./updates.ts";
import { versionInfo, type VersionInfo } from "./release.ts";
import type { Role } from "./types.ts";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const CONFIG_FIELDS = new Set(["github_user", "others", "branches", "exclude_owners", "exclude_repos", "include_repos", "setup_done", "update_check", "owner_login", "skills_dirs"]);
const LIST_FIELDS = ["branches", "exclude_owners", "exclude_repos", "include_repos", "skills_dirs"] as const;
const CLI = join(ROOT, "src", "cli.ts");

export interface Job { running: boolean; since?: string; repos_done: number; current: string | null; errors: { repo: string | null; error: string }[]; result: any }

/** Run the devlog CLI in a child process (keeps the event loop free during long gh calls). */
function runCli(args: string[], onLine?: (line: string) => void): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [...process.execArgv, CLI, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    let buf = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => {
      err += d;
      buf += d;
      const lines = buf.split("\n");
      buf = lines.pop()!;
      lines.forEach((l) => onLine?.(l));
    });
    child.on("close", (code) => {
      if (code === 0 || code === 3) resolvePromise(out);
      else reject(new ApiError(502, (() => { try { return JSON.parse(out).error; } catch { return err.trim() || `devlog ${args[0]} failed`; } })()));
    });
  });
}

export interface AppOptions {
  dbFile: string; cfgFile?: string; demo?: boolean; hosts?: Set<string>; whois?: (ip: string) => Who; urls?: string[];
  network?: Network["mode"]; // local: only loopback, always the owner, no whois
}

export class App {
  db: DB;
  opts: AppOptions;
  whois: (ip: string) => Who;
  version: VersionInfo;
  job: Job = { running: false, repos_done: 0, current: null, errors: [], result: null };
  repoCache = new Map<string, { at: number; repos: DiscoveredRepo[] }>();

  constructor(opts: AppOptions) {
    this.opts = { cfgFile: configPath(), ...opts };
    this.db = connect(opts.dbFile); // migrates (with a backup) after an upgrade
    this.whois = cachedWhois(60_000, opts.whois);
    this.syncRepos();
    // what this process runs, read once: a later `devlog update` changes the files, not this process
    this.version = opts.demo ? { version: VERSION, channel: "release", ref: `v${VERSION}`, release: true, label: `${VERSION} (release)` } : versionInfo(this.config().channel);
  }

  // demo mode never reads or writes the real config: it keeps an invented one in memory
  demoConfig: Config = { ...defaultConfig(), github_user: "alex-at-northwind", setup_done: true, exclude_owners: ["some-oss"] };
  config = (): Config => (this.opts.demo ? structuredClone(this.demoConfig) : loadConfig(this.opts.cfgFile));

  /** Apply the config's inclusions and exclusions to the repositories' approval state. */
  syncRepos() {
    const cfg = this.config();
    transaction(this.db, () => syncRepos(this.db, cfg));
  }

  /** Save a config changed by an action (demo mode keeps it in memory). */
  saveConfig(cfg: Config) {
    if (this.opts.demo) this.demoConfig = cfg;
    else saveConfig(cfg, this.opts.cfgFile);
  }

  role(ip: string): [Role, Partial<Who>] {
    // local mode listens on 127.0.0.1 only; refuse anything else anyway rather than ask tailscale about it
    if (this.opts.network === "local") return isLoopback(ip) ? ["owner", { login: "", name: "local", node: "localhost" }] : ["none", {}];
    const cfg = this.config();
    const [role, who] = decide(ip, { ownerLogin: cfg.owner_login, others: cfg.others, whois: this.whois });
    // demo mode touches nothing but the demo DB, so every identified tailnet user may try every screen
    return this.opts.demo && who.login ? ["owner", who] : [role, who];
  }

  startCollect(since: string): Job {
    if (this.job.running) throw new ApiError(409, "a collection is already running");
    this.job = { running: true, since, repos_done: 0, current: null, errors: [], result: null };
    runCli(["collect", "--since", since, "--json"], (line) => {
      const m = line.match(/^ {2}(\S+): \+/);
      if (m) Object.assign(this.job, { current: m[1], repos_done: this.job.repos_done + 1 });
    })
      .then((out) => {
        this.job.result = JSON.parse(out);
        this.job.errors = this.job.result.errors ?? [];
      })
      .catch((e) => this.job.errors.push({ repo: null, error: e.message }))
      .finally(() => (this.job.running = false));
    return this.job;
  }

  async discover(user: string, months: number): Promise<DiscoveredRepo[]> {
    const key = `${user}:${months}`;
    const hit = this.repoCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.repos;
    const out = await runCli(["repos", "--github-user", user, "--months", String(months), "--all", "--json"]);
    const repos = JSON.parse(out).repos as DiscoveredRepo[];
    this.repoCache.set(key, { at: Date.now(), repos });
    return repos;
  }
}

// ---------------------------------------------------------------- API handlers

interface Ctx { app: App; role: Role; who: Partial<Who>; query: URLSearchParams; body: any; params: Record<string, string> }
type Handler = (ctx: Ctx) => unknown | Promise<unknown>;

const DEMO_SETUP = {
  requirements: [
    { id: "node", ok: true, detail: "Node.js 24.11.0", fix: null, needs: null, required: true },
    { id: "gh", ok: true, detail: "/usr/bin/gh", fix: null, needs: null, required: true },
    { id: "gh_login", ok: true, detail: "alex-rivera, alex-at-northwind", fix: null, needs: null, required: true },
    { id: "tailscale", ok: true, detail: "Tailscale IP 100.101.102.103: reachable from your other devices", fix: null, needs: null, required: false },
    { id: "agent", ok: false, detail: "neither Claude Code nor Codex found", fix: "install Claude Code (https://claude.com/claude-code) or Codex (https://developers.openai.com/codex)", needs: "human", required: true },
  ],
  accounts: [{ login: "alex-rivera", active: false, state: "success" }, { login: "alex-at-northwind", active: true, state: "success" }],
  skills: {
    ok: false, shared_dir: "~/.agents/skills", conflicts: [],
    agents: [{ id: "claude", name: "Claude Code", how: "link in ~/.claude/skills" }, { id: "codex", name: "Codex", how: "reads ~/.agents/skills" }],
    targets: [
      { kind: "shared", id: "shared", name: "shared (~/.agents/skills)", dir: "~/.agents/skills", mode: "copy", skills: { "devlog-record": "current", "devlog-recall": "current" } },
      { kind: "agent", id: "claude", name: "Claude Code", dir: "~/.claude/skills", mode: "link", skills: { "devlog-record": "current", "devlog-recall": "missing" } },
    ],
  },
  link: { path: "~/.local/bin/devlog", linked: true, on_path: true, target: "~/devlog/devlog" },
  urls: ["http://devbox.tailnet-example.ts.net:8790/", "http://100.101.102.103:8790/"],
  network: "tailscale",
};

const DEMO_REPOS: DiscoveredRepo[] = [
  { name: "northwind-shop/storefront", prs: 48, commits: 6, excluded: false, manual: false },
  { name: "northwind-shop/payments-api", prs: 21, commits: 2, excluded: false, manual: false },
  { name: "northwind-shop/search-service", prs: 9, commits: 0, excluded: false, manual: false },
  { name: "northwind-shop/infra", prs: 7, commits: 11, excluded: false, manual: false },
  { name: "alex-rivera/dotfiles", prs: 0, commits: 23, excluded: false, manual: false },
  { name: "some-oss/awesome-list", prs: 1, commits: 0, excluded: true, manual: false },
];

function applyConfig(cfg: Config, body: Record<string, unknown>): Config {
  const unknown = Object.keys(body).filter((k) => !CONFIG_FIELDS.has(k));
  if (unknown.length) throw new ApiError(400, `unknown fields: ${unknown.join(", ")}`);
  if ("others" in body && !["read", "none"].includes(body.others as string)) throw new ApiError(400, "others must be 'read' or 'none'");
  for (const key of LIST_FIELDS) {
    if (key in body && !(Array.isArray(body[key]) && (body[key] as unknown[]).every((x) => typeof x === "string" && x.trim()))) {
      throw new ApiError(400, `${key} must be a list of non-empty strings`);
    }
  }
  if ("skills_dirs" in body && !(body.skills_dirs as string[]).every((d) => /^(~\/|\/)/.test(d.trim()))) {
    throw new ApiError(400, "skills_dirs must be absolute paths (/… or ~/…)");
  }
  for (const [key, value] of Object.entries(body)) {
    if (typeof value !== typeof (cfg as any)[key]) throw new ApiError(400, `${key} has the wrong type`);
    (cfg as any)[key] = Array.isArray(value) ? value.map((x) => String(x).trim()) : value;
  }
  return cfg;
}

const api: Record<string, Handler> = {
  "GET /api/me": ({ app, role, who }) => {
    const cfg = app.config();
    return { role, who, network: app.opts.network ?? "tailscale", version: VERSION, version_label: app.version.label, channel: app.version.channel, demo: !!app.opts.demo, setup_done: cfg.setup_done, github_user: cfg.github_user, stats: queries.stats(app.db) };
  },
  "GET /api/home": ({ app, query }) => ({
    ...queries.recent(app.db, { weeks: Number(query.get("weeks") || 6), before: query.get("before") || undefined }),
    stats: queries.stats(app.db),
  }),
  "GET /api/search": ({ app, query }) => {
    const q = (query.get("q") || "").trim();
    const tech = Number(query.get("tech")) || undefined;
    return { query: q, results: q ? search(app.db, q, { limit: Math.min(Number(query.get("limit") || 30), 100), techId: tech }) : [] };
  },
  "GET /api/tech": ({ app, query }) => ({ technologies: listTechs(app.db, query.get("new") === "1"), kinds: KINDS }),
  "GET /api/tech/:id": ({ app, query, params }) => {
    const data = queries.tech(app.db, Number(params.id), Number(query.get("year")) || undefined);
    if (!data) throw new ApiError(404, "technology not found");
    return data;
  },
  // "Where from?": the tasks and learnings tagged with a technology, with their PRs and commits
  "GET /api/tech/:id/sources": ({ app, params }) => {
    const data = queries.techOrigins(app.db, Number(params.id));
    if (!data) throw new ApiError(404, "technology not found");
    return data;
  },
  "GET /api/task/:id": ({ app, params }) => {
    const data = queries.task(app.db, Number(params.id));
    if (!data) throw new ApiError(404, "task not found");
    return data;
  },
  "POST /api/tech/merge": ({ app, body }) => transaction(app.db, () => merge(app.db, String(body.from ?? ""), String(body.into ?? ""))),
  "POST /api/tech/review": ({ app, body }) => transaction(app.db, () => markReviewed(app.db, String(body.name ?? ""), body.kind)),
  // "not a technology": unlinked everywhere, deleted, and dropped by every later `devlog add`
  "POST /api/tech/ignore": ({ app, body }) => transaction(app.db, () => ignoreTech(app.db, String(body.name ?? ""))),
  "POST /api/tech/unignore": ({ app, body }) => transaction(app.db, () => unignoreTech(app.db, String(body.name ?? ""))),
  "GET /api/ignored": ({ app }) => ({ ignored: listIgnored(app.db) }),
  "GET /api/setup": ({ app }) => {
    const base = app.opts.demo ? DEMO_SETUP : {
      requirements: requirements(app.config().network),
      accounts: ghAccounts(),
      skills: skillsStatus(skillsOptions(app.config())),
      link: linkStatus(),
      urls: app.opts.urls ?? [],
      network: app.opts.network ?? "tailscale",
    };
    return { ...base, config: app.config(), queue: queueCounts(app.db), job: app.job };
  },
  "POST /api/setup/discover": async ({ app, body }) => {
    const cfg = applyConfig(app.config(), Object.fromEntries(Object.entries(body).filter(([k]) => CONFIG_FIELDS.has(k))));
    if (!cfg.github_user) throw new ApiError(400, "choose a GitHub account first");
    const raw = app.opts.demo ? DEMO_REPOS : await app.discover(cfg.github_user, Number(body.months) || 12);
    const manual = new Set(cfg.include_repos);
    const repos = raw.map((r) => ({ ...r, manual: r.manual || manual.has(r.name), excluded: !manual.has(r.name) && repoExcluded(r.name, cfg) }));
    for (const name of manual) if (!repos.some((r) => r.name === name)) repos.push({ name, prs: 0, commits: 0, excluded: false, manual: true });
    return { repos };
  },
  "PUT /api/config": ({ app, body }) => {
    const cfg = applyConfig(app.config(), body);
    app.saveConfig(cfg);
    app.syncRepos();
    return { config: cfg };
  },
  // repositories and their approval state; the page notice lists those awaiting approval
  "GET /api/repos": ({ app }) => ({ repos: listRepos(app.db) }),
  "POST /api/repos/approve": ({ app, body }) => {
    const r = transaction(app.db, () => approveRepo(app.db, app.config(), String(body.name ?? "")));
    if (r.config_changed) app.saveConfig(r.config);
    return { ...r, config: undefined };
  },
  "POST /api/repos/exclude": ({ app, body }) => {
    const r = transaction(app.db, () => excludeRepo(app.db, app.config(), String(body.name ?? "")));
    if (r.config_changed) app.saveConfig(r.config);
    return { ...r, config: undefined };
  },
  // body: { title, body, keywords: [...], techs: [...] }; technologies are compared with the current ones
  "PUT /api/learning/:id": ({ app, body, params }) => {
    const id = Number(params.id);
    const strings = (v: unknown, name: string) => {
      if (v === undefined) return undefined;
      if (!Array.isArray(v) || !v.every((x) => typeof x === "string")) throw new ApiError(400, `${name} must be a list of strings`);
      return v.map((x) => x.trim()).filter(Boolean);
    };
    for (const key of ["title", "body"]) if (body[key] !== undefined && typeof body[key] !== "string") throw new ApiError(400, `${key} must be a string`);
    const techs = strings(body.techs, "techs");
    let add: string[] = [];
    let remove: string[] = [];
    if (techs) {
      const current = all(app.db, "SELECT t.id, t.name FROM learning_tech x JOIN technologies t ON t.id = x.tech_id WHERE x.learning_id = ?", [id]);
      const kept = new Set<number>();
      for (const name of techs) {
        const row = lookup(app.db, name);
        if (row && current.some((c) => c.id === row.id)) kept.add(Number(row.id));
        else add.push(name);
      }
      remove = current.filter((c) => !kept.has(Number(c.id))).map((c) => c.name);
    }
    return editLearning(app.db, id, { title: body.title, body: body.body, keywords: strings(body.keywords, "keywords"), add_techs: add, remove_techs: remove });
  },
  "DELETE /api/learning/:id": ({ app, params }) => deleteLearning(app.db, Number(params.id)),
  "POST /api/skills/install": ({ app }) => (app.opts.demo ? { installed: [], conflicts: [], agents: DEMO_SETUP.skills.agents } : installSkills(skillsOptions(app.config()))),
  "POST /api/link": ({ app }) => (app.opts.demo ? DEMO_SETUP.link : link()),
  "POST /api/collect": ({ app, body }) => {
    const months = Number(body.months) || 0;
    if (app.opts.demo) return { ...app.job, result: { repos: 5, prs: 0, commits: 0, pending: 2, errors: [] } };
    return app.startCollect(months ? `${Math.min(months, 60)}m` : "1d");
  },
  "GET /api/collect/status": ({ app }) => ({ job: app.job, queue: queueCounts(app.db) }),
  // the dev channel updates with git pull, so it gets no release notice
  "GET /api/update": async ({ app }) => {
    const cfg = app.config();
    return app.opts.demo || !cfg.update_check || cfg.channel === "dev" ? { current: VERSION, available: false } : cachedCheck();
  },
};

const OWNER_ONLY = new Set(Object.keys(api).filter((k) => !k.startsWith("GET /api/me") && !/^GET \/api\/(home|search|tech|task)/.test(k)));

const routes = Object.entries(api).map(([key, handler]) => {
  const [method, path] = key.split(" ");
  const re = new RegExp(`^${path.replace(/:(\w+)/g, "(?<$1>\\d+)")}$`);
  return { key, method, re, handler, ownerOnly: OWNER_ONLY.has(key) };
});

// ---------------------------------------------------------------- HTTP plumbing

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json" };

function send(res: ServerResponse, status: number, body: string | Buffer, type: string, extra: Record<string, string> = {}) {
  res.writeHead(status, { "Content-Type": type, "Content-Length": Buffer.byteLength(body), ...SECURITY_HEADERS, ...extra });
  res.end(res.req.method === "HEAD" ? undefined : body);
}

const sendJson = (res: ServerResponse, status: number, data: unknown) =>
  send(res, status, JSON.stringify(data), "application/json; charset=utf-8", { "Cache-Control": "no-store" });

async function readJson(req: IncomingMessage): Promise<any> {
  if (!(req.headers["content-type"] ?? "").startsWith("application/json")) throw new ApiError(415, "expected application/json");
  // CSRF: browsers always send Origin on cross-site POST/PUT; it must be this very host
  const origin = req.headers.origin;
  if (origin && new URL(origin).host.toLowerCase() !== (req.headers.host ?? "").toLowerCase()) throw new ApiError(403, "cross-origin request refused");
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new ApiError(413, "request too large");
    chunks.push(chunk);
  }
  try {
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  } catch (e) {
    throw new ApiError(400, `invalid JSON: ${(e as Error).message}`);
  }
}

async function serveStatic(res: ServerResponse, name: string) {
  const path = normalizePath(join(WEB_DIR, name));
  if (!path.startsWith(WEB_DIR + "/")) return send(res, 404, "not found", "text/plain");
  try {
    send(res, 200, await readFile(path), TYPES[extname(path)] ?? "application/octet-stream", { "Cache-Control": "no-cache" });
  } catch {
    send(res, 404, "not found", "text/plain");
  }
}

export function handler(app: App) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    // DNS rebinding guard: only answer to names and addresses of this machine
    const host = (req.headers.host ?? "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
    if (app.opts.hosts && !app.opts.hosts.has(host)) return send(res, 421, "unknown host", "text/plain");
    const [role, who] = app.role(req.socket.remoteAddress ?? "");
    if (role === "none") return send(res, 403, "devlog: this device is not allowed. Ask the owner to allow other tailnet users.", "text/plain; charset=utf-8");
    const url = new URL(req.url ?? "/", "http://devlog.invalid");
    if (url.pathname.startsWith("/static/")) return serveStatic(res, decodeURIComponent(url.pathname.slice("/static/".length)));
    if (!url.pathname.startsWith("/api/")) return serveStatic(res, "index.html");
    try {
      const method = req.method === "HEAD" ? "GET" : req.method;
      for (const r of routes) {
        const m = url.pathname.match(r.re);
        if (!m || r.method !== method) continue;
        if (r.ownerOnly && role !== "owner") throw new ApiError(403, "only the owner can do this");
        // DELETE goes through the same JSON and same-origin checks as the other writes
        const body = method === "POST" || method === "PUT" || method === "DELETE" ? await readJson(req) : {};
        return sendJson(res, 200, await r.handler({ app, role, who, query: url.searchParams, body, params: m.groups ?? {} }));
      }
      throw new ApiError(404, "not found");
    } catch (e) {
      const status = e instanceof ApiError ? e.status : e instanceof TechError || e instanceof EditError || e instanceof RepoError ? 400 : 500;
      if (status === 500) console.error(e);
      sendJson(res, status, { error: (e as Error).message });
    }
  };
}

export interface Running { urls: string[]; network: Network; servers: Server[]; stop: () => Promise<void> }

/**
 * Start listening: on 127.0.0.1 and the Tailscale IPv4, or on 127.0.0.1 only in local mode (see network.ts).
 * Throws TailscaleError only when the config requires Tailscale (network = "tailscale") and it is not running.
 */
export async function serve(opts: { dbFile: string; cfgFile?: string; port: number; demo?: boolean; network?: Network }): Promise<Running> {
  const net = opts.network ?? resolveNetwork(loadConfig(opts.cfgFile ?? configPath()).network);
  const urls = urlsFor(net, opts.port);
  const { network: _, port: __, ...appOpts } = opts;
  const app = new App({ ...appOpts, hosts: new Set(net.hosts), urls, network: net.mode });
  const { servers, stop } = await listen(app, net.addresses, opts.port);
  return { urls, network: net, servers, stop };
}

/** Listen on each address; `stop` closes every connection, then the database (checkpointing the WAL). */
export async function listen(app: App, addresses: string[], port: number): Promise<{ servers: Server[]; stop: () => Promise<void> }> {
  const servers: Server[] = [];
  try {
    for (const addr of addresses) {
      servers.push(await new Promise<Server>((ok, fail) => {
        const s = createServer(handler(app));
        s.once("error", fail);
        s.listen(port, addr, () => ok(s));
      }));
    }
  } catch (e) {
    servers.forEach((s) => s.close());
    throw e;
  }
  const stop = async () => {
    await Promise.all(servers.map((s) => new Promise<void>((done) => {
      s.close(() => done());
      s.closeAllConnections(); // keep-alive connections would otherwise hold close() open
    })));
    if (app.db.isOpen) app.db.close();
  };
  return { servers, stop };
}
