// `devlog` command line. Every command supports --json. Exit codes: 0 ok, 1 error, 2 usage, 3 needs attention.
import { existsSync, readFileSync } from "node:fs";
import { createConnection } from "node:net";
import { parseArgs } from "node:util";
import { installSkills, link } from "./agents.ts";
import * as collect from "./collect.ts";
import { configPath, dbPath, demoDbPath, loadConfig, saveConfig } from "./config.ts";
import { connect, migrate, schemaVersion, transaction } from "./db.ts";
import { buildDemo } from "./demo.ts";
import { doctor } from "./doctor.ts";
import { add, EntryError, schema } from "./entries.ts";
import { LAUNCHER, VERSION } from "./paths.ts";
import * as queries from "./queries.ts";
import { report, toMarkdown } from "./report.ts";
import { HL_END, HL_START, search } from "./search.ts";
import * as service from "./service.ts";
import { ipv4, selfInfo, TailscaleError } from "./tailscale.ts";
import { KINDS, listTechs, markReviewed, merge, TechError } from "./techs.ts";
import * as updates from "./updates.ts";

const OK = 0, ERROR = 1, USAGE = 2, ATTENTION = 3;

const OPTIONS = {
  json: { type: "boolean" }, demo: { type: "boolean" }, db: { type: "string" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
  port: { type: "string" }, owner: { type: "string" }, since: { type: "string" }, limit: { type: "string" }, skip: { type: "string", multiple: true },
  note: { type: "string" }, kind: { type: "string" }, check: { type: "boolean" }, months: { type: "string" }, all: { type: "boolean" },
  "github-user": { type: "string" }, exclude: { type: "string", multiple: true }, include: { type: "string", multiple: true },
  branches: { type: "string" }, others: { type: "string" },
} as const;

type Opts = { [K in keyof typeof OPTIONS]?: (typeof OPTIONS)[K] extends { multiple: true } ? string[] : (typeof OPTIONS)[K]["type"] extends "boolean" ? boolean : string };

class Out {
  json: boolean;
  constructor(json: boolean) { this.json = json; }
  emit(data: unknown, text?: string) {
    if (this.json) console.log(JSON.stringify(data, null, 2));
    else if (text !== undefined) console.log(text);
  }
  error(message: string, code = ERROR, extra: Record<string, unknown> = {}): number {
    if (this.json) console.log(JSON.stringify({ error: message, ...extra }, null, 2));
    else console.error(`devlog: ${message}`);
    return code;
  }
}

const HELP = `devlog ${VERSION}: a searchable log of your engineering work, built from GitHub.

Usage: devlog <command> [options]      (every command accepts --json)

Setup
  start [--port N] [--owner LOGIN]   create config and DB if missing, start the web server, print the setup URL
  init --github-user LOGIN [--exclude OWNER|PATTERN]... [--include OWNER/NAME]... [--branches a,b] [--port N] [--others read|none]
                                     configure without the web wizard
  doctor                             check requirements and setup; says how to fix each problem and who must do it
  link                               put \`devlog\` on PATH (~/.local/bin/devlog -> this clone)
  skills install                     install the devlog skills for Claude Code and Codex
  service install|uninstall          run the server in the background (systemd user unit / launchd agent)
  update [--check]                   upgrade the clone to the latest release tag
  serve [--port N]                   run the web server in the foreground (used by the service)

Daily use
  collect [--since 1d|2w|6m|DATE]    queue new merged PRs and central-branch commits (default: since last collect)
  repos [--months N] [--all]         repositories found on GitHub, with counts
  queue [--limit N] | --skip ID... [--note TEXT]   pending sources and how to read them / skip some
  add FILE|-                         record entries (JSON, see \`devlog schema\`); one transaction per entry
  schema                             print the JSON schema accepted by \`devlog add\`
  search QUERY...                    full-text search over tasks and learnings
  show TASK_ID                       one task with its learnings and sources
  tech list | review [NAME [--kind K]] | merge FROM INTO
  report [--since 1d]                Markdown summary of what was recorded

Other
  demo                               build a separate database with invented data
  migrate                            apply pending database migrations (backs up the DB first)

Global options: --json, --demo (use the demo database), --db FILE
`;

const dbFile = (o: Opts) => o.db ?? (o.demo ? demoDbPath() : dbPath());
const open = (o: Opts) => connect(dbFile(o));

function portBusy(port: number): Promise<boolean> {
  return new Promise((ok) => {
    const s = createConnection({ port, host: "127.0.0.1" });
    s.once("connect", () => { s.destroy(); ok(true); });
    s.once("error", () => ok(false));
  });
}

function intOpt(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new UsageError(`--${name} must be a positive integer`);
  return n;
}

class UsageError extends Error {}

// ---------------------------------------------------------------- commands

type Command = (args: string[], o: Opts, out: Out) => number | Promise<number>;

const commands: Record<string, Command> = {
  async start(_args, o, out) {
    const cfgFile = configPath();
    const created: string[] = [];
    if (!existsSync(cfgFile) && !o.demo) {
      const cfg = loadConfig(cfgFile);
      try { cfg.owner_login = o.owner ?? selfInfo().login; } catch { cfg.owner_login = o.owner ?? ""; }
      saveConfig(cfg, cfgFile);
      created.push(cfgFile);
    }
    if (o.demo && !existsSync(demoDbPath()) && !o.db) buildDemo(demoDbPath());
    if (!existsSync(dbFile(o))) created.push(dbFile(o));
    open(o).close(); // creates and migrates (backing up an existing DB first)
    const cfg = loadConfig(cfgFile);
    const port = intOpt(o.port, "port") ?? cfg.port;
    try { ipv4(); } catch (e) {
      return out.error(`${(e as Error).message}. devlog is only reachable over Tailscale: install it (https://tailscale.com/download), run \`sudo tailscale up\`, then try again.`);
    }
    const page = cfg.setup_done || o.demo ? "" : "setup";
    if (await portBusy(port)) {
      const info = selfInfo();
      const url = `http://${info.dns_name || info.ip}:${port}/${page}`;
      out.emit({ running: true, urls: [url], created }, `devlog is already running (the service?): ${url}`);
      return OK;
    }
    if (!cfg.owner_login && !o.demo) {
      console.error("warning: no owner Tailscale login detected (tagged device?). Only this machine has owner access; set owner_login in the config or use --owner.");
    }
    const { urls } = await serve(o, port);
    const lines = [`devlog ${VERSION} is running. Open:`, ...urls.map((u) => `  ${u}${page}`)];
    if (created.length) lines.push(`created: ${created.join(", ")}`);
    lines.push("Press Ctrl+C to stop. To keep it running, install the service (setup page or `devlog service install`).");
    out.emit({ running: true, urls: urls.map((u) => u + page), created }, lines.join("\n"));
    return new Promise<number>(() => {}); // serve until killed
  },

  async serve(_args, o, out) {
    const cfg = loadConfig();
    const port = intOpt(o.port, "port") ?? cfg.port;
    try {
      const { urls } = await serve(o, port);
      out.emit({ urls }, `devlog ${VERSION} listening on ${urls.join(", ")}`);
    } catch (e) {
      if (e instanceof TailscaleError) return out.error(`${e.message}. devlog only listens on Tailscale; run \`sudo tailscale up\`.`);
      return out.error(`cannot listen on port ${port}: ${(e as Error).message}`);
    }
    return new Promise<number>(() => {});
  },

  init(_args, o, out) {
    if (!o["github-user"]) throw new UsageError("init needs --github-user LOGIN (the GitHub account whose work to read)");
    const cfg = loadConfig();
    cfg.github_user = o["github-user"];
    for (const x of o.exclude ?? []) {
      const list = x.includes("/") ? cfg.exclude_repos : cfg.exclude_owners;
      if (!list.includes(x)) list.push(x);
    }
    for (const x of o.include ?? []) {
      if (!/^[\w.-]+\/[\w.-]+$/.test(x)) throw new UsageError(`--include must be owner/name: ${x}`);
      if (!cfg.include_repos.includes(x)) cfg.include_repos.push(x);
    }
    if (o.branches) cfg.branches = o.branches.split(",").map((b) => b.trim()).filter(Boolean);
    if (o.port) cfg.port = intOpt(o.port, "port")!;
    if (o.others) {
      if (o.others !== "read" && o.others !== "none") throw new UsageError("--others must be read or none");
      cfg.others = o.others;
    }
    if (o.owner) cfg.owner_login = o.owner;
    if (!cfg.owner_login) try { cfg.owner_login = selfInfo().login; } catch { /* no tailscale yet */ }
    cfg.setup_done = true;
    const path = saveConfig(cfg);
    open(o).close();
    out.emit({ config: cfg, path }, `saved ${path}\n${Object.entries(cfg).map(([k, v]) => `  ${k} = ${JSON.stringify(v)}`).join("\n")}`);
    return OK;
  },

  doctor(_args, _o, out) {
    const result = doctor();
    const lines = result.checks.map((c) => {
      const mark = c.ok ? "ok  " : c.required ? "FAIL" : "warn";
      return `[${mark}] ${c.id.padEnd(10)} ${c.detail}${c.fix ? `\n            fix (${c.needs}): ${c.fix}` : ""}`;
    });
    if (result.next) lines.push("", `next: ${result.next.fix}${result.next.needs === "human" ? "   (needs you)" : ""}`);
    out.emit(result, lines.join("\n"));
    return result.ok ? OK : ATTENTION;
  },

  link(_args, _o, out) {
    const r = link();
    out.emit(r, `${r.path} -> ${LAUNCHER}${r.hint ? `\n${r.hint}` : ""}`);
    return OK;
  },

  collect(_args, o, out) {
    const cfg = loadConfig();
    const db = open(o);
    const last = collect.lastCollect(db);
    const since = o.since ? collect.parseSince(o.since) : last ? new Date(Date.parse(last) - 86400_000) : collect.parseSince("30d");
    // progress always goes to stderr (the web UI reads it)
    const result = collect.collect(collect.makeGh(cfg.github_user), db, cfg, since, (repo, a) => console.error(`  ${repo}: +${a.prs} PRs, +${a.commits} commits`));
    const text = [`collected since ${since.toISOString().slice(0, 10)} from ${result.repos} repos: ${result.prs} new PRs, ${result.commits} new commits; ${result.pending} pending in the queue`,
      ...result.errors.map((e) => `  error in ${e.repo}: ${e.error}`)].join("\n");
    out.emit(result, text);
    return result.errors.length ? ATTENTION : OK;
  },

  repos(_args, o, out) {
    const cfg = loadConfig();
    if (o["github-user"]) cfg.github_user = o["github-user"];
    if (!cfg.github_user) throw new UsageError("no GitHub user: pass --github-user or run the setup");
    const since = collect.parseSince(`${intOpt(o.months, "months") ?? 12}m`);
    const repos = collect.discover(collect.makeGh(cfg.github_user), cfg, since).filter((r) => o.all || !r.excluded);
    out.emit({ repos }, repos.map((r) => `${r.excluded ? "x" : " "} ${r.name.padEnd(48)} ${String(r.prs).padStart(4)} PRs ${String(r.commits).padStart(4)} commits${r.manual ? "  (added)" : ""}`).join("\n") || "no repositories found");
    return OK;
  },

  queue(args, o, out) {
    const db = open(o);
    if (o.skip?.length) {
      // accepts --skip 1 2 3, --skip 1,2 and --skip 1 --skip 2
      const ids = [...o.skip, ...args].flatMap((s) => s.split(",")).map((s) => intOpt(s, "skip")!);
      const n = collect.skip(db, ids, o.note);
      out.emit({ skipped: n }, `skipped ${n} source(s)`);
      return OK;
    }
    const items = collect.queue(db, intOpt(o.limit, "limit"));
    const counts = collect.queueCounts(db);
    const lines = [`${counts.pending} pending, ${counts.done} done, ${counts.skipped} skipped`];
    for (const s of items) lines.push(`#${String(s.id).padEnd(5)} ${s.repo} ${s.kind} ${String(s.ref).slice(0, 12)}  ${s.merged_at ?? ""}  ${s.title ?? ""}`, ...s.read.map((r: string) => `       ${r}`));
    out.emit({ counts, pending: items }, lines.join("\n"));
    return OK;
  },

  add(args, o, out) {
    const file = args[0];
    if (!file) throw new UsageError("add needs a file, or - for stdin");
    let data: unknown;
    try { data = JSON.parse(readFileSync(file === "-" ? 0 : file, "utf8")); } catch (e) {
      return out.error(`cannot read JSON: ${(e as Error).message}`, USAGE);
    }
    const db = open(o);
    const results = [];
    for (const [i, entry] of (Array.isArray(data) ? data : [data]).entries()) {
      try {
        results.push(add(db, entry));
      } catch (e) {
        if (e instanceof EntryError) {
          return out.json ? out.error(`entry ${i} is invalid`, USAGE, { errors: e.errors, added: results })
            : out.error(`entry ${i} is invalid (nothing written for it):\n  ${e.errors.join("\n  ")}\nSchema: devlog schema`, USAGE);
        }
        if (e instanceof TechError) return out.error(`entry ${i}: ${e.message}`, USAGE, { added: results });
        throw e;
      }
    }
    out.emit({ results }, results.map((r) => `${r.action} task ${r.task_id} (${r.key}), ${r.learnings.length} learning(s)` +
      (r.new_technologies.length ? `; new technologies to review: ${r.new_technologies.join(", ")}` : "")).join("\n"));
    return OK;
  },

  schema(_args, _o) {
    console.log(JSON.stringify(schema(), null, 2));
    return OK;
  },

  search(args, o, out) {
    if (!args.length) throw new UsageError("search needs a query");
    const results = search(open(o), args.join(" "), { limit: intOpt(o.limit, "limit") ?? 20 })
      .map((r) => ({ ...r, snippet: (r.snippet ?? "").replaceAll(HL_START, "**").replaceAll(HL_END, "**") }));
    out.emit({ results }, results.map((r) =>
      `[${r.type} ${r.type === "learning" ? r.id : r.id}] ${r.title}  (${r.repo ?? ""}${r.ticket ? " " + r.ticket : ""}, ${(r.date ?? "").slice(0, 10)})\n    ${r.snippet}` +
      (r.type === "learning" ? `\n    devlog show ${r.task_id}` : `\n    devlog show ${r.id}`)).join("\n") || "no results");
    return results.length ? OK : ATTENTION;
  },

  show(args, o, out) {
    const id = intOpt(args[0], "id");
    if (!id) throw new UsageError("show needs a task id");
    const t = queries.task(open(o), id);
    if (!t) return out.error(`task ${id} not found`);
    const lines = [`${t.title}  [${t.repo}${t.ticket ? " " + t.ticket : ""}]`, "", t.summary];
    if (t.problem) lines.push("", `Problem: ${t.problem}`);
    if (t.solution) lines.push("", `Solution: ${t.solution}`);
    lines.push("", `Technologies: ${t.techs.map((x: any) => x.name).join(", ")}`);
    if (t.keywords.length) lines.push(`Keywords: ${t.keywords.join(", ")}`);
    for (const l of t.learnings) lines.push("", `Learning: ${l.title}`, `  ${l.body}`);
    lines.push("", ...t.sources.map((s: any) => `${s.kind} ${String(s.ref).slice(0, 12)} ${s.url ?? ""}`));
    out.emit(t, lines.join("\n"));
    return OK;
  },

  tech(args, o, out) {
    const [action = "list", ...names] = args;
    const db = open(o);
    try {
      if (action === "merge") {
        if (names.length !== 2) throw new UsageError("tech merge needs FROM INTO");
        const r = transaction(db, () => merge(db, names[0], names[1]));
        out.emit(r, `merged ${r.merged} into ${r.into} (${r.tasks} tasks, ${r.learnings} learnings); "${r.merged}" is now an alias`);
        return OK;
      }
      if (action === "review" && names.length) {
        if (o.kind && !KINDS.includes(o.kind as any)) throw new UsageError(`--kind must be one of ${KINDS.join(", ")}`);
        const r = transaction(db, () => markReviewed(db, names.join(" "), o.kind));
        out.emit(r, `kept ${r.reviewed}`);
        return OK;
      }
      if (action !== "list" && action !== "review") throw new UsageError("tech list | review [NAME] | merge FROM INTO");
    } catch (e) {
      if (e instanceof TechError) return out.error(e.message);
      throw e;
    }
    const items = listTechs(db, action === "review");
    const lines = items.map((t) => `${t.name.padEnd(30)} ${t.kind.padEnd(10)} ${String(t.tasks).padStart(3)} tasks ${String(t.learnings).padStart(3)} learnings${t.is_new ? "  NEW" : ""}${t.aliases.length ? `  aka ${t.aliases.join(", ")}` : ""}`);
    if (action === "review") lines.push(items.length ? "\nKeep: devlog tech review NAME [--kind K]   Duplicate: devlog tech merge FROM INTO" : "nothing to review");
    out.emit({ technologies: items }, lines.join("\n"));
    return OK;
  },

  report(_args, o, out) {
    const data = report(open(o), collect.parseSince(o.since ?? "1d"));
    out.emit(data, toMarkdown(data));
    return OK;
  },

  skills(args, _o, out) {
    if (args[0] !== "install") throw new UsageError("usage: devlog skills install");
    const done = installSkills();
    if (!Object.keys(done).length) return out.error("neither Claude Code nor Codex found; install one and run this again");
    out.emit({ installed: done }, Object.entries(done).map(([a, p]) => `${a}: ${p.join(", ")}`).join("\n"));
    return OK;
  },

  service(args, _o, out) {
    try {
      if (args[0] === "install") {
        const r = service.install();
        out.emit(r, `installed ${r.installed}${r.hint ? `\n${r.hint}` : ""}`);
      } else if (args[0] === "uninstall") {
        const r = service.uninstall();
        out.emit(r, r.removed ? `removed ${r.removed}` : "not installed");
      } else throw new UsageError("usage: devlog service install|uninstall");
    } catch (e) {
      if (e instanceof service.ServiceError) return out.error(e.message);
      throw e;
    }
    return OK;
  },

  demo(_args, o, out) {
    const r = buildDemo(o.db ?? demoDbPath());
    out.emit(r, `demo database with ${r.tasks} invented tasks: ${r.db}\ntry: devlog --demo search webhook   or   devlog start --demo`);
    return OK;
  },

  migrate(_args, o, out) {
    const path = dbFile(o);
    const db = connect(path, { migrateNow: false });
    const r = migrate(db, path);
    out.emit({ ...r, version: schemaVersion(db) }, r.applied.length ? `applied ${r.applied.join(", ")}${r.backup ? ` (backup: ${r.backup})` : ""}` : `database is up to date (schema ${schemaVersion(db)})`);
    return OK;
  },

  async update(_args, o, out) {
    if (!updates.isGitClone()) return out.error("devlog is not running from a git clone; reinstall with `git clone https://github.com/WillyWilliam00/devlog`");
    const info = await updates.check();
    if (info.error) return out.error(`cannot check for updates: ${info.error}`);
    if (!info.available) {
      out.emit(info, `devlog ${info.current} is up to date${info.latest ? ` (latest release ${info.latest})` : ""}`);
      return OK;
    }
    const notes = [`devlog ${info.latest} is available (you have ${info.current})`, "", ...info.changes.flatMap((c) => [`## ${c.version}`, c.notes, ""])].join("\n");
    if (o.check) {
      out.emit(info, `${notes}\nUpgrade with: devlog update`);
      return ATTENTION;
    }
    if (!out.json) console.log(notes);
    let steps: string[];
    try {
      ({ steps } = await updates.checkout(info.tag!));
    } catch (e) {
      return out.error((e as Error).message);
    }
    // the new version's code runs the migrations (and backs up the DB first)
    const { spawnSync } = await import("node:child_process");
    const m = spawnSync(LAUNCHER, ["migrate", "--json"], { encoding: "utf8" });
    if (m.status !== 0) return out.error(`checked out ${info.tag} but migrations failed: ${m.stdout || m.stderr}`);
    steps.push("devlog migrate");
    if (service.isInstalled()) {
      try { service.restart(); steps.push("restarted the service"); } catch (e) { steps.push(`could not restart the service: ${(e as Error).message}`); }
    }
    out.emit({ upgraded_to: info.latest, steps, migrate: JSON.parse(m.stdout) }, `upgraded to ${info.latest}: ${steps.join(", ")}`);
    return OK;
  },
};

async function serve(o: Opts, port: number) {
  const { serve: start } = await import("./server.ts");
  return start({ dbFile: dbFile(o), port, demo: !!o.demo });
}

export async function main(argv = process.argv.slice(2)): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    console.error(`devlog: ${(e as Error).message}\nRun \`devlog --help\` for usage.`);
    return USAGE;
  }
  const o = parsed.values as Opts;
  const [name, ...args] = parsed.positionals;
  if (o.version) return console.log(`devlog ${VERSION}`), OK;
  if (o.help || !name) return console.log(HELP), name || o.help ? OK : USAGE;
  const out = new Out(!!o.json);
  const command = commands[name];
  if (!command) return out.error(`unknown command ${JSON.stringify(name)}; run \`devlog --help\``, USAGE);
  try {
    return await command(args, o, out);
  } catch (e) {
    if (e instanceof UsageError) return out.error(e.message, USAGE);
    if (e instanceof collect.GhError || e instanceof TailscaleError) return out.error(e.message);
    if (process.env.DEVLOG_DEBUG) console.error(e);
    return out.error((e as Error).message);
  }
}

if (process.argv[1]?.endsWith("cli.ts")) {
  main().then((code) => process.exit(code));
}
