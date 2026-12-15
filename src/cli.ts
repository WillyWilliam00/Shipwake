// `devlog` command line. Every command supports --json. Exit codes: 0 ok, 1 error, 2 usage, 3 needs attention.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createConnection } from "node:net";
import { parseArgs } from "node:util";
import { link } from "./agents.ts";
import { agentById, AGENTS, expandDir, installSkills, skillsPresent, skillsStatus, uninstallSkills, type InstallResult } from "./skills.ts";
import * as collect from "./collect.ts";
import { configPath, dbPath, demoDbPath, loadConfig, saveConfig, skillsOptions } from "./config.ts";
import { connect, migrate, schemaVersion, transaction } from "./db.ts";
import { buildDemo } from "./demo.ts";
import { doctor } from "./doctor.ts";
import { deleteLearning, deleteTech, editLearning, editTask, EditError, splitCandidates, splitTask, type EditResult } from "./edit.ts";
import { approveRepo, excludeRepo, listRepos, RepoError, syncRepos } from "./repos.ts";
import { add, EntryError, schema } from "./entries.ts";
import { LAUNCHER, VERSION } from "./paths.ts";
import * as queries from "./queries.ts";
import { report, toMarkdown } from "./report.ts";
import { latestTag, pinToLatestRelease, versionInfo, type Channel } from "./release.ts";
import { HL_END, HL_START, search } from "./search.ts";
import { NETWORK_SETTINGS, resolveNetwork, urlsFor, type Network, type NetworkSetting } from "./network.ts";
import { selfInfo, TailscaleError } from "./tailscale.ts";
import { ignoreTech, KINDS, listIgnored, listTechs, lookup, markReviewed, merge, TechError, unignoreTech, type TechSummary } from "./techs.ts";
import * as updates from "./updates.ts";

const OK = 0, ERROR = 1, USAGE = 2, ATTENTION = 3;

const OPTIONS = {
  json: { type: "boolean" }, demo: { type: "boolean" }, db: { type: "string" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" },
  port: { type: "string" }, owner: { type: "string" }, since: { type: "string" }, limit: { type: "string" }, skip: { type: "string", multiple: true },
  note: { type: "string" }, kind: { type: "string" }, check: { type: "boolean" }, months: { type: "string" }, all: { type: "boolean" },
  "github-user": { type: "string" }, exclude: { type: "string", multiple: true }, include: { type: "string", multiple: true },
  branches: { type: "string" }, others: { type: "string" }, dev: { type: "boolean" }, local: { type: "boolean" }, network: { type: "string" },
  agent: { type: "string", multiple: true }, "skills-dir": { type: "string", multiple: true }, copy: { type: "boolean" }, ignored: { type: "boolean" },
  title: { type: "string" }, summary: { type: "string" }, problem: { type: "string" }, solution: { type: "string" }, body: { type: "string" },
  keywords: { type: "string", multiple: true }, "add-keyword": { type: "string", multiple: true }, "remove-keyword": { type: "string", multiple: true },
  tech: { type: "string", multiple: true }, "add-tech": { type: "string", multiple: true }, "remove-tech": { type: "string", multiple: true },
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
  start [--port N] [--owner LOGIN] [--dev] [--local]
                                     create config and DB if missing, run the web server in the foreground (Ctrl+C stops it);
                                     the first start of a fresh clone switches it to the latest release unless --dev.
                                     With Tailscale running it is reachable from your devices; without it (or with --local)
                                     only from this machine, at http://localhost:PORT
  init --github-user LOGIN [--exclude OWNER|PATTERN]... [--include OWNER/NAME]... [--branches a,b] [--port N] [--others read|none]
       [--network auto|local|tailscale]
                                     configure without the web wizard
  doctor                             check requirements and setup; says how to fix each problem and who must do it
  link                               put \`devlog\` on PATH (~/.local/bin/devlog -> this clone)
  skills install [--agent ID]... [--skills-dir PATH]... [--copy]
                                     install the devlog skills: a copy in ~/.agents/skills (read by most agents) and a
                                     link for Claude Code; --agent/--skills-dir add more (saved in the config), --copy
                                     copies instead of linking. Agents: ${AGENTS.map((a) => a.id).join(", ")}
  skills status | uninstall          where the skills are installed and whether they are current / remove devlog's copies
  update [--check]                   upgrade the clone to the latest release tag
  serve [--port N] [--local]         run the web server only (no config/DB creation, no setup URL)

Daily use
  collect [--since 1d|2w|6m|DATE]    queue new merged PRs and central-branch commits (default: since last collect);
                                     sources of a repository seen for the first time wait for your approval
  repos [--months N] [--all]         repositories found on GitHub, with counts
  repos review [--all]               repositories awaiting approval (--all: every known repository and its state)
  repos approve|exclude OWNER/NAME   keep a new repository, or exclude it (config exclusion; its queue is skipped)
  queue [--limit N] | --skip ID... [--note TEXT]   pending sources and how to read them / skip some
  add FILE|-                         record entries (JSON, see \`devlog schema\`); one transaction per entry
  schema                             print the JSON schema accepted by \`devlog add\`
  search QUERY...                    full-text search over tasks and learnings
  show TASK_ID                       one task with its learnings and sources (and the other tasks of each source)
  task edit ID [--title T] [--summary S] [--problem P] [--solution S] [--add-keyword K]... [--remove-keyword K]...
               [--add-tech NAME]... [--remove-tech NAME]...
  task split [ID]                    one task per ticket for a task recorded with several (no ID: list them)
  learning edit ID [--title T] [--body B] [--keywords K]... [--add-keyword K]... [--remove-keyword K]...
                   [--tech NAME]... [--remove-tech NAME]...
  learning delete ID
  tech list [--ignored] | review [NAME [--kind K]] | merge FROM INTO | delete NAME   (review also lists unused technologies)
  tech ignore NAME | unignore NAME   "not a technology": unlink it everywhere, delete it, and drop the name from
                                     every later \`devlog add\` / undo that
  tech show NAME                     where a technology comes from: its tasks and learnings, with their PRs and commits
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
      // First start of a fresh clone: installs follow the latest release, `main` is for development.
      if (!o.dev) {
        const pin = pinToLatestRelease();
        if (pin.action === "dirty") {
          return out.error(`this clone has local changes, so devlog will not switch it to the latest release (${pin.tag}):\n${pin.changes}\n` +
            "Keep them with `git stash` (or drop them with `git checkout -- .`) and run `./devlog start` again, " +
            "or run `./devlog start --dev` to use this checkout as a development version.");
        }
        if (pin.action === "checked-out") {
          if (!out.json) console.error(`switched this clone to the latest release, ${pin.tag}`);
          return relaunch(); // continue the setup with the release's own code
        }
        if (pin.action === "no-release") {
          console.error("warning: devlog has no release yet, so this is an unreleased development version from " +
            `${versionInfo("release").ref ?? "this checkout"}. It may change without notice; \`devlog update\` moves to the first release once it exists.` +
            (pin.fetchError ? ` (could not fetch tags: ${pin.fetchError})` : ""));
        }
      }
      const cfg = loadConfig(cfgFile);
      cfg.channel = o.dev ? "dev" : "release";
      try { cfg.owner_login = o.owner ?? selfInfo().login; } catch { cfg.owner_login = o.owner ?? ""; }
      saveConfig(cfg, cfgFile);
      created.push(cfgFile);
    } else if (o.dev && !o.demo) {
      const cfg = loadConfig(cfgFile);
      if (cfg.channel !== "dev") saveConfig({ ...cfg, channel: "dev" }, cfgFile);
    }
    if (o.demo && !existsSync(demoDbPath()) && !o.db) buildDemo(demoDbPath());
    if (!existsSync(dbFile(o))) created.push(dbFile(o));
    open(o).close(); // creates and migrates (backing up an existing DB first)
    const cfg = loadConfig(cfgFile);
    const port = intOpt(o.port, "port") ?? cfg.port;
    let net: Network;
    try {
      net = resolveNetwork(cfg.network, { local: o.local });
    } catch (e) {
      return out.error(`${(e as Error).message}. The config says network = "tailscale": start Tailscale (\`sudo tailscale up\`), ` +
        'or set network = "auto" (or run with --local) to use devlog from this machine only.');
    }
    const page = cfg.setup_done || o.demo ? "" : "setup";
    if (await portBusy(port)) {
      const urls = urlsFor(net, port).map((u) => u + page);
      out.emit({ running: true, urls, network: net.mode, created }, `devlog is already running (in another terminal?): ${urls[0]}`);
      return OK;
    }
    if (net.mode === "tailscale" && !cfg.owner_login && net.self.login && !o.demo) {
      // set up without Tailscale, started with it now: this machine's login is the owner's
      cfg.owner_login = net.self.login;
      saveConfig({ ...loadConfig(cfgFile), owner_login: cfg.owner_login }, cfgFile);
    }
    if (net.mode === "tailscale" && !cfg.owner_login && !o.demo) {
      console.error("warning: no owner Tailscale login detected (tagged device?). Only this machine has owner access; set owner_login in the config or use --owner.");
    }
    const running = await serve(o, port, net);
    const lines = [`devlog ${describeVersion(cfg.channel)} is running. Open:`, ...running.urls.map((u) => `  ${u}${page}`)];
    if (net.mode === "local") {
      lines.push(net.reason === "no-tailscale"
        ? `Local only: Tailscale is not running (${net.detail}), so devlog listens on this machine only. ` +
          "Install and start Tailscale (https://tailscale.com/download) and restart devlog to open it from your other devices."
        : "Local only: devlog listens on this machine only.");
    }
    if (created.length) lines.push(`created: ${created.join(", ")}`);
    lines.push("Press Ctrl+C to stop. devlog is reachable only while this keeps running.");
    out.emit({ running: true, urls: running.urls.map((u) => u + page), network: net.mode, created }, lines.join("\n"));
    return untilStopped(running, out);
  },

  async serve(_args, o, out) {
    const cfg = loadConfig();
    const port = intOpt(o.port, "port") ?? cfg.port;
    let running;
    try {
      running = await serve(o, port, resolveNetwork(cfg.network, { local: o.local }));
    } catch (e) {
      if (e instanceof TailscaleError) return out.error(`${e.message}. The config says network = "tailscale"; run \`sudo tailscale up\`, or use --local.`);
      return out.error(`cannot listen on port ${port}: ${(e as Error).message}`);
    }
    out.emit({ urls: running.urls, network: running.network.mode }, `devlog ${VERSION} listening on ${running.urls.join(", ")}${running.network.mode === "local" ? " (local only)" : ""} (Ctrl+C stops it)`);
    return untilStopped(running, out);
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
    if (o.network) {
      if (!NETWORK_SETTINGS.includes(o.network as NetworkSetting)) throw new UsageError(`--network must be one of ${NETWORK_SETTINGS.join(", ")}`);
      cfg.network = o.network as NetworkSetting;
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
    const result = collect.collect(collect.makeGh(cfg.github_user), db, cfg, since, (repo, a) => console.error(`  ${repo}: +${a.prs} PRs, +${a.commits} commits${a.skipped ? `, ${a.skipped} queued commits skipped` : ""}${a.awaiting_approval ? " (new repository, awaiting approval)" : ""}`));
    const text = [`collected since ${since.toISOString().slice(0, 10)} from ${result.repos} repos: ${result.prs} new PRs, ${result.commits} new commits${result.skipped ? `, ${result.skipped} queued commits skipped (not direct)` : ""}; ${result.pending} pending in the queue`,
      ...result.awaiting_approval.map((r) => `  awaiting approval: ${r.name} (${r.prs} PRs, ${r.commits} commits): devlog repos approve|exclude ${r.name}`),
      ...result.errors.map((e) => `  error in ${e.repo}: ${e.error}`)].join("\n");
    out.emit(result, text);
    return result.errors.length ? ATTENTION : OK;
  },

  repos(args, o, out) {
    const [action, name] = args;
    if (action) return reposAction(action, name, o, out);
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
    transaction(db, () => syncRepos(db, loadConfig()));
    if (o.skip?.length) {
      // accepts --skip 1 2 3, --skip 1,2 and --skip 1 --skip 2
      const ids = [...o.skip, ...args].flatMap((s) => s.split(",")).map((s) => intOpt(s, "skip")!);
      const n = collect.skip(db, ids, o.note);
      out.emit({ skipped: n }, `skipped ${n} source(s)`);
      return OK;
    }
    const items = collect.queue(db, intOpt(o.limit, "limit"));
    const counts = collect.queueCounts(db);
    const lines = [`${counts.pending} pending, ${counts.done} done, ${counts.skipped} skipped` +
      (counts.awaiting_approval ? `, ${counts.awaiting_approval} awaiting repo approval (devlog repos review)` : "")];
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
      (r.new_technologies.length ? `; new technologies to review: ${r.new_technologies.join(", ")}` : "") +
      (r.ignored_technologies.length ? `; dropped ${r.ignored_technologies.join(", ")} (the owner marked them as not technologies: do not add them under another name)` : "")).join("\n"));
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
      `[${r.type} ${r.id}] ${r.title}  (${r.repo ?? ""}${r.ticket ? " " + r.ticket : ""}, ${(r.date ?? "").slice(0, 10)})\n    ${r.snippet}` +
      (r.sources.length ? `\n    sources: ${r.sources.map((s) => queries.sourceLabel(s) + (s.tasks.length ? ` (also ${s.tasks.map((x) => x.ticket ?? `task ${x.id}`).join(", ")})` : "")).join(", ")}` : "") +
      (r.type === "learning" ? `\n    devlog show ${r.task_id}` : `\n    devlog show ${r.id}`)).join("\n") || "no results");
    return results.length ? OK : ATTENTION;
  },

  show(args, o, out) {
    const id = intOpt(args[0], "id");
    if (!id) throw new UsageError("show needs a task id");
    const t = queries.task(open(o), id);
    if (!t) return out.error(`task ${id} not found`);
    const lines = [`Task ${t.id}: ${t.title}  [${t.repo}${t.ticket ? " " + t.ticket : ""}]`, "", t.summary];
    if (t.problem) lines.push("", `Problem: ${t.problem}`);
    if (t.solution) lines.push("", `Solution: ${t.solution}`);
    lines.push("", `Technologies: ${t.techs.map((x: any) => x.name).join(", ")}`);
    if (t.keywords.length) lines.push(`Keywords: ${t.keywords.join(", ")}`);
    for (const l of t.learnings) lines.push("", `Learning ${l.id}: ${l.title}`, `  ${l.body}`);
    lines.push("", ...t.sources.map((s: any) => `${s.kind} ${String(s.ref).slice(0, 12)} ${s.url ?? ""}` +
      (s.tasks.length ? `\n    also in: ${s.tasks.map((x: any) => `task ${x.id}${x.ticket ? ` (${x.ticket})` : ""}`).join(", ")}` : "")));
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
      if (action === "delete") {
        if (!names.length) throw new UsageError("tech delete needs a NAME");
        const r = deleteTech(db, names.join(" "));
        out.emit(r, `deleted ${r.deleted}`);
        return OK;
      }
      if (action === "ignore" || action === "unignore") {
        if (!names.length) throw new UsageError(`tech ${action} needs a NAME`);
        const name = names.join(" ");
        if (action === "ignore") {
          const r = transaction(db, () => ignoreTech(db, name));
          out.emit(r, `${r.ignored} is not a technology: removed from ${r.tasks} task(s) and ${r.learnings} learning(s); ` +
            `devlog add drops ${r.names.join(", ")} from now on (undo: devlog tech unignore ${JSON.stringify(r.ignored)})`);
        } else {
          const r = transaction(db, () => unignoreTech(db, name));
          out.emit(r, `${r.names.join(", ")} can be technologies again (the links removed before are not restored)`);
        }
        return OK;
      }
      if (action === "list" && o.ignored) {
        const ignored = listIgnored(db);
        out.emit({ ignored }, ignored.map((x) => `${x.name}${x.aliases.length ? `  (also ${x.aliases.join(", ")})` : ""}  ignored ${x.ignored_at.slice(0, 10)}`).join("\n") || "no ignored names");
        return OK;
      }
      if (action === "show") {
        if (!names.length) throw new UsageError("tech show needs a NAME");
        const name = names.join(" ");
        const found = lookup(db, name);
        if (!found) return out.error(`unknown technology: ${name}`);
        const r = queries.techOrigins(db, found.id)!;
        const date = (d: string | null) => (d ?? "").slice(0, 10);
        const sources = (list: any[]) => list.map((s) => `\n      ${s.label}  ${s.url}`).join("");
        const lines = [`${r.name}  (${r.kind}${r.is_new ? ", new" : ""})`];
        lines.push("", `Tasks (${r.tasks.length}):`, ...r.tasks.map((t: any) =>
          `  [task ${t.id}] ${t.title}  (${t.repo}${t.ticket ? " " + t.ticket : ""}, ${date(t.date)})${sources(t.sources)}`));
        lines.push("", `Learnings (${r.learnings.length}):`, ...r.learnings.map((l: any) =>
          `  [learning ${l.id}] ${l.title}${l.task_id ? `  (task ${l.task_id}${l.ticket ? " " + l.ticket : ""})` : ""}${sources(l.sources)}`));
        if (!r.tasks.length && !r.learnings.length) lines.push("", "Unused: no task or learning is tagged with it.");
        out.emit(r, lines.join("\n"));
        return OK;
      }
      if (action === "review" && names.length) {
        if (o.kind && !KINDS.includes(o.kind as any)) throw new UsageError(`--kind must be one of ${KINDS.join(", ")}`);
        const r = transaction(db, () => markReviewed(db, names.join(" "), o.kind));
        out.emit(r, `kept ${r.reviewed}`);
        return OK;
      }
      if (action !== "list" && action !== "review") throw new UsageError("tech list [--ignored] | show NAME | review [NAME] | merge FROM INTO | delete NAME | ignore NAME | unignore NAME");
    } catch (e) {
      if (e instanceof TechError || e instanceof EditError) return out.error(e.message);
      throw e;
    }
    const items = listTechs(db, action === "review");
    const row = (t: TechSummary) => `${t.name.padEnd(30)} ${t.kind.padEnd(10)} ${String(t.tasks).padStart(3)} tasks ${String(t.learnings).padStart(3)} learnings${t.is_new ? "  NEW" : ""}${t.aliases.length ? `  aka ${t.aliases.join(", ")}` : ""}`;
    const lines = items.map(row);
    if (action !== "review") {
      out.emit({ technologies: items }, lines.join("\n"));
      return OK;
    }
    // technologies left without any task or learning (after edits): listed, never deleted automatically
    const unused = listTechs(db).filter((t) => !t.tasks && !t.learnings);
    if (items.length) lines.push("\nKeep: devlog tech review NAME [--kind K]   Duplicate: devlog tech merge FROM INTO");
    if (unused.length) lines.push("", "Unused (no task, no learning):", ...unused.map(row), "\nDelete: devlog tech delete NAME");
    out.emit({ technologies: items, unused }, items.length || unused.length ? lines.join("\n") : "nothing to review");
    return OK;
  },

  task(args, o, out) {
    const [action, idArg] = args;
    const db = open(o);
    if (action === "split") {
      if (!idArg) {
        const candidates = splitCandidates(db);
        out.emit({ candidates }, candidates.map((c) => `task ${c.id} [${c.repo} ${c.ticket}] ${c.title}\n    devlog task split ${c.id}   -> ${c.keys.join(", ")}`).join("\n") ||
          "no task holds several tickets");
        return OK;
      }
      const r = splitTask(db, intOpt(idArg, "id")!);
      out.emit(r, `split task ${r.from.id} (${r.from.ticket}) into ${r.tasks.map((x) => `task ${x.id} ${x.ticket}${x.action === "merged" ? " (existing)" : ""}`).join(", ")}\n` +
        "Each new task starts as a copy: refine it with devlog task edit, and drop learnings that belong elsewhere with devlog learning delete.");
      return OK;
    }
    if (action !== "edit") throw new UsageError("task edit ID [options] | task split [ID]");
    const id = intOpt(idArg, "id");
    if (!id) throw new UsageError("task edit needs a task id");
    const patch = {
      title: o.title, summary: o.summary, problem: o.problem, solution: o.solution,
      add_keywords: list(o["add-keyword"], o.keywords), remove_keywords: list(o["remove-keyword"]),
      add_techs: list(o["add-tech"], o.tech), remove_techs: list(o["remove-tech"]),
    };
    if (o.body !== undefined) throw new UsageError("tasks have no --body; use --summary, --problem or --solution");
    requireChange(patch);
    const r = editTask(db, id, patch);
    out.emit(r, editText("task", r));
    return OK;
  },

  learning(args, o, out) {
    const [action, idArg] = args;
    const id = intOpt(idArg, "id");
    if (!id || (action !== "edit" && action !== "delete")) throw new UsageError("learning edit ID [options] | learning delete ID");
    const db = open(o);
    if (action === "delete") {
      const r = deleteLearning(db, id);
      out.emit(r, `deleted learning ${r.deleted} (${r.title})`);
      return OK;
    }
    const patch = {
      title: o.title, body: o.body, keywords: o.keywords ? list(o.keywords) : undefined,
      add_keywords: list(o["add-keyword"]), remove_keywords: list(o["remove-keyword"]),
      add_techs: list(o["add-tech"], o.tech), remove_techs: list(o["remove-tech"]),
    };
    for (const key of ["summary", "problem", "solution"] as const) if (o[key] !== undefined) throw new UsageError(`learnings have no --${key}; use --title or --body`);
    requireChange(patch);
    const r = editLearning(db, id, patch);
    out.emit(r, editText("learning", r));
    return OK;
  },

  report(_args, o, out) {
    const data = report(open(o), collect.parseSince(o.since ?? "1d"));
    out.emit(data, toMarkdown(data));
    return OK;
  },

  skills(args, o, out) {
    const action = args[0];
    let cfg = loadConfig();
    if (action === "install") {
      const unknown = (o.agent ?? []).filter((id) => !agentById(id));
      if (unknown.length) throw new UsageError(`unknown agent ${unknown.join(", ")}; known: ${AGENTS.map((a) => a.id).join(", ")}`);
      // --agent, --skills-dir and --copy are saved, so `devlog update` installs to the same places
      const agents = [...new Set([...cfg.skills_agents, ...(o.agent ?? [])])];
      const dirs = [...new Set([...cfg.skills_dirs, ...(o["skills-dir"] ?? []).map((d) => expandDir(d))])];
      const copy = cfg.skills_copy || !!o.copy;
      if (agents.length !== cfg.skills_agents.length || dirs.length !== cfg.skills_dirs.length || copy !== cfg.skills_copy) {
        cfg = { ...cfg, skills_agents: agents, skills_dirs: dirs, skills_copy: copy };
        saveConfig(cfg);
      }
      const r = installSkills(skillsOptions(cfg));
      out.emit(r, installText(r));
      return r.conflicts.length ? ATTENTION : OK;
    }
    if (action === "status") {
      const s = skillsStatus(skillsOptions(cfg));
      const lines = [
        `agents: ${s.agents.map((a) => `${a.name} (${a.how})`).join("; ") || "none detected"}`,
        ...s.targets.map((t) => `${t.dir}  [${t.kind === "agent" ? t.name : t.kind}, ${t.mode}]\n` +
          Object.entries(t.skills).map(([n, st]) => `    ${n}: ${st === "foreign" ? "someone else's folder (left alone)" : st}`).join("\n")),
      ];
      if (s.conflicts.length) lines.push("", "Folders not made by devlog are never overwritten: move them away first.");
      if (!s.ok) lines.push("", "Install or refresh: devlog skills install");
      out.emit(s, lines.join("\n"));
      return s.ok ? OK : ATTENTION;
    }
    if (action === "uninstall") {
      const r = uninstallSkills(skillsOptions(cfg));
      out.emit(r, [...r.removed.map((p) => `removed ${p}`), ...r.kept.map((k) => `kept ${k.path}: ${k.reason}`)].join("\n") || "nothing to remove");
      return OK;
    }
    throw new UsageError("devlog skills install [--agent ID]... [--skills-dir PATH]... [--copy] | skills status | skills uninstall");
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
    if (loadConfig().channel === "dev") {
      const text = `This clone is on the dev channel (${versionInfo("dev").label}), so devlog update does not move it. ` +
        `Update it with \`git pull\` in ${LAUNCHER.replace(/\/devlog$/, "")}, then restart ./devlog start. ` +
        'To follow releases instead, set channel = "release" in the config and run devlog update.';
      out.emit({ channel: "dev", updated: false, message: text }, text);
      return OK;
    }
    if (!updates.isGitClone()) return out.error("devlog is not running from a git clone; reinstall with `git clone https://github.com/WillyWilliam00/devlog`");
    const info = await updates.check();
    if (info.error) return out.error(`cannot check for updates: ${info.error}`);
    if (!info.available) {
      const text = info.reason === "ahead"
        ? `devlog ${info.current} is newer than the latest release (${info.latest}), so devlog update does not move it back; it moves once a newer release exists`
        : `devlog ${info.current} is up to date${info.latest ? ` (latest release ${info.latest})` : ""}`;
      out.emit(info, text);
      return OK;
    }
    const head = info.reason === "not-at-tag"
      ? `this clone is at ${versionInfo("release").ref ?? "a commit"}, not at the ${info.tag} release; devlog update moves it there`
      : `devlog ${info.latest} is available (you have ${info.current})`;
    const notes = [head, "", ...info.changes.flatMap((c) => [`## ${c.version}`, c.notes, ""])].join("\n").trimEnd() + "\n";
    // forward-only migrations: never check out code older than the database it would open
    const schemaAtTag = await updates.migrationsAt(info.tag!);
    let dbSchema = 0;
    if (existsSync(dbFile(o))) {
      const db = connect(dbFile(o), { migrateNow: false });
      dbSchema = schemaVersion(db);
      db.close();
    }
    if (schemaAtTag && dbSchema > schemaAtTag) {
      return out.error(`the database uses schema ${dbSchema}, newer than ${info.tag} knows (${schemaAtTag}); ` +
        `this clone ran unreleased code. Stay on it with channel = "dev" in the config, or wait for the next release.`);
    }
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
    const m = spawnSync(LAUNCHER, ["migrate", "--json"], { encoding: "utf8" });
    if (m.status !== 0) return out.error(`checked out ${info.tag} but migrations failed: ${m.stdout || m.stderr}`);
    steps.push("devlog migrate");
    // the skills of the new version: refreshed where devlog installed them before (its own code does it)
    let skills: InstallResult | null = null;
    if (skillsPresent(skillsOptions(loadConfig()))) {
      const s = spawnSync(LAUNCHER, ["skills", "install", "--json"], { encoding: "utf8" });
      try { skills = JSON.parse(s.stdout); } catch { /* reported below */ }
      steps.push(skills ? "devlog skills install" : `devlog skills install failed: ${(s.stderr || s.stdout).trim()}`);
    }
    const restart = "If `./devlog start` is running, stop it with Ctrl+C and start it again to use the new version.";
    out.emit({ upgraded_to: info.latest, steps, migrate: JSON.parse(m.stdout), skills, restart }, `${info.reason === "not-at-tag" ? "moved to the release" : "upgraded to"} ${info.latest}: ${steps.join(", ")}\n${restart}`);
    return OK;
  },
};

commands.tasks = commands.task;
commands.learnings = commands.learning;

/** Values of a repeatable option; each may also hold a comma-separated list. */
function list(...values: (string[] | undefined)[]): string[] {
  return values.flatMap((v) => v ?? []).flatMap((v) => v.split(",")).map((v) => v.trim()).filter(Boolean);
}

function installText(r: InstallResult): string {
  const lines = [
    `agents: ${r.agents.map((a) => `${a.name} (${a.how})`).join("; ") || "none detected (the copy in ~/.agents/skills is there for when you install one)"}`,
    ...r.installed.map((i) => `${i.how === "link" ? "linked" : "copied"} ${i.path}${i.replaced ? " (replaced an older devlog copy)" : ""}`),
    ...r.conflicts.map((c) => `skipped ${c.path}: ${c.reason}`),
  ];
  return lines.join("\n");
}

function requireChange(patch: Record<string, unknown>) {
  if (!Object.values(patch).some((v) => (Array.isArray(v) ? v.length : v !== undefined))) throw new UsageError("nothing to change: pass at least one option (see devlog --help)");
}

function editText(kind: string, r: EditResult): string {
  return r.action === "unchanged" ? `${kind} ${r.id} unchanged` :
    `updated ${kind} ${r.id}: ${r.changed.join(", ")}${r.new_technologies.length ? `; new technologies to review: ${r.new_technologies.join(", ")}` : ""}`;
}

function reposAction(action: string, name: string | undefined, o: Opts, out: Out): number {
  const db = open(o);
  const cfg = loadConfig();
  transaction(db, () => syncRepos(db, cfg));
  if (action === "review") {
    const repos = listRepos(db, o.all ? undefined : "pending-approval");
    const text = repos.map((r) => `${r.state.padEnd(16)} ${r.name.padEnd(48)} ${String(r.prs).padStart(4)} PRs ${String(r.commits).padStart(4)} commits queued`).join("\n");
    const pending = repos.filter((r) => r.state === "pending-approval");
    out.emit({ repos }, (text || "no repository awaiting approval") +
      (pending.length ? "\n\nKeep: devlog repos approve OWNER/NAME   Leave out: devlog repos exclude OWNER/NAME" : ""));
    return OK;
  }
  if (action !== "approve" && action !== "exclude") throw new UsageError("repos [--months N] [--all] | repos review [--all] | repos approve|exclude OWNER/NAME");
  if (!name) throw new UsageError(`repos ${action} needs OWNER/NAME`);
  try {
    if (action === "approve") {
      const r = transaction(db, () => approveRepo(db, cfg, name));
      if (r.config_changed) saveConfig(r.config);
      out.emit({ ...r, config: undefined }, `approved ${r.repo}: ${r.queued} queued source(s) now go to the agent${r.config_changed ? " (added to include_repos)" : ""}`);
    } else {
      const r = transaction(db, () => excludeRepo(db, cfg, name));
      if (r.config_changed) saveConfig(r.config);
      out.emit({ ...r, config: undefined }, `excluded ${r.repo}: ${r.skipped} queued source(s) skipped${r.config_changed ? ", added to exclude_repos" : ""}`);
    }
  } catch (e) {
    if (e instanceof RepoError) return out.error(e.message, USAGE);
    throw e;
  }
  return OK;
}

/** "0.2.0 (latest release)", "0.2.0 (release)", "0.2.0 (dev, main)" or "0.2.0 (unreleased, main)". */
function describeVersion(channel: Channel): string {
  const v = versionInfo(channel);
  return v.release && channel === "release" && latestTag() === `v${v.version}` ? `${v.version} (latest release)` : v.label;
}

/** Run the same command again with the code now checked out, forwarding its exit code. */
function relaunch(): Promise<number> {
  return new Promise((done) => {
    const child = spawn(LAUNCHER, process.argv.slice(2), { stdio: "inherit" });
    // Ctrl+C reaches the child through the terminal; a SIGTERM sent to this process is passed on
    process.on("SIGINT", () => {});
    process.on("SIGTERM", () => child.kill("SIGTERM"));
    child.on("exit", (code) => done(code ?? ERROR));
  });
}

/** Keep serving until Ctrl+C (SIGINT) or SIGTERM, then close connections and the database and exit 0. */
function untilStopped(running: { stop: () => Promise<void> }, out: Out): Promise<number> {
  return new Promise((resolveExit) => {
    let stopping = false;
    const onSignal = () => {
      if (stopping) process.exit(ERROR); // second Ctrl+C: do not wait
      stopping = true;
      if (!out.json) console.error("\nstopping devlog…");
      running.stop().then(() => resolveExit(OK), () => resolveExit(ERROR));
    };
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
  });
}

async function serve(o: Opts, port: number, network: Network) {
  const { serve: start } = await import("./server.ts");
  return start({ dbFile: dbFile(o), port, demo: !!o.demo, network });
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
    if (e instanceof UsageError || e instanceof EditError || e instanceof RepoError) return out.error(e.message, USAGE);
    if (e instanceof collect.GhError || e instanceof TailscaleError) return out.error(e.message);
    if (process.env.DEVLOG_DEBUG) console.error(e);
    return out.error((e as Error).message);
  }
}

if (process.argv[1]?.endsWith("cli.ts")) {
  // process.exit() drops what a pipe has not taken yet (64 KiB): exit only once stdout and stderr are flushed
  main().then((code) => {
    process.exitCode = code;
    process.stdout.write("", () => process.stderr.write("", () => process.exit(code)));
  });
}
