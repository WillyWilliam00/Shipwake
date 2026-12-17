// The rules of guard-bash (Claude Code PreToolUse on Bash), as pure functions of the command and a context.
// A safety net, not a sandbox: a command built at run time (variables, scripts written to a file, eval of fetched
// text, aliases) can get past these checks. They stop the common, honest mistakes; review stops the rest.
import { basename, join } from "node:path";
import { DENYLIST_MESSAGE } from "./path-rules.ts";
import { isInside, isStrictlyInside, resolveWord } from "./paths.ts";
import { parseShell, type Segment } from "./shell.ts";

const DEFAULT_BRANCH = "main";

export interface BashContext {
  /** Where the command starts (the session's working directory). */
  cwd: string;
  home: string;
  /** The OS temp folder and its aliases (`os.tmpdir()`, `/tmp`); the first one is `$TMPDIR`. */
  tmpDirs: string[];
  /** The root of the git worktree the session works in, if any. */
  worktreeRoot: string | undefined;
  /** The branch checked out in the worktree that contains `dir` (undefined when detached or unknown). */
  currentBranch(dir: string): string | undefined;
  /** The bodies of the npm scripts called `name` in the worktree's package.json files. */
  npmScripts(name: string): string[];
}

/** A simple command after its variable assignments and wrappers (sudo, env, npx, bash -c, …) are removed. */
interface Command {
  words: string[];
  env: Record<string, string>;
  cwd: string;
  stdin: string[];
  redirects: Segment["redirects"];
  /** The whole text this command came from (for SQL piped in with echo). */
  source: string;
}

const MAX_DEPTH = 4;
const KEYWORDS = new Set(["!", "{", "}", "then", "do", "else", "elif", "if", "while", "until", "time", "fi", "done"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** Skips the leading options of a wrapper; `withValue` lists the options that take the next word as value. */
function skipOptions(words: string[], from: number, withValue: Set<string>): number {
  let i = from;
  while (i < words.length && words[i].startsWith("-")) {
    if (words[i] === "--") return i + 1;
    if (withValue.has(words[i])) i++;
    i++;
  }
  return i;
}

const SUDO_VALUES = new Set(["-u", "-g", "-C", "-D", "-h", "-p", "-r", "-t", "-U"]);
const ENV_VALUES = new Set(["-u", "--unset", "-C", "--chdir", "-S", "--split-string"]);
const XARGS_VALUES = new Set(["-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a", "--max-args", "--max-procs"]);
const NPX_VALUES = new Set(["-p", "--package", "-c", "--call", "-w", "--workspace"]);
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "ksh"]);

/** Unwraps one level of wrapper; returns the remaining words, a script to analyse instead, or nothing to change. */
function unwrap(words: string[]): { words: string[] } | { script: string } | undefined {
  const program = basename(words[0]);
  switch (program) {
    case "sudo":
      return { words: words.slice(skipOptions(words, 1, SUDO_VALUES)) };
    case "env": {
      let i = skipOptions(words, 1, ENV_VALUES);
      while (i < words.length && ASSIGNMENT.test(words[i])) i++;
      return { words: words.slice(i) };
    }
    case "command":
    case "builtin":
    case "exec":
    case "nohup":
    case "stdbuf":
      return { words: words.slice(skipOptions(words, 1, new Set())) };
    case "nice":
      return { words: words.slice(skipOptions(words, 1, new Set(["-n"]))) };
    case "timeout":
      return { words: words.slice(skipOptions(words, 1, new Set(["-s", "-k", "--signal", "--kill-after"])) + 1) };
    case "xargs":
      return { words: words.slice(skipOptions(words, 1, XARGS_VALUES)) };
    case "npx":
    case "pnpx":
    case "bunx":
      return { words: words.slice(skipOptions(words, 1, NPX_VALUES)) };
    case "npm":
    case "pnpm":
    case "yarn":
      if (["exec", "x", "dlx"].includes(words[1])) return { words: words.slice(skipOptions(words, 2, NPX_VALUES)) };
      return undefined;
    case "eval":
      return { script: words.slice(1).join(" ") };
    default:
      if (SHELLS.has(program)) {
        const flag = words.findIndex((w, i) => i > 0 && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(w));
        if (flag !== -1 && words[flag + 1] !== undefined) return { script: words[flag + 1] };
      }
      return undefined;
  }
}

/** Every simple command in `src`, including command substitutions, `bash -c` scripts and `eval` arguments. */
function commands(src: string, cwd: string, ctx: BashContext, depth = 0): Command[] {
  if (depth > MAX_DEPTH) return [];
  const { segments, substitutions } = parseShell(src);
  const result: Command[] = substitutions.flatMap((s) => commands(s, cwd, ctx, depth + 1));
  let dir = cwd;
  for (const segment of segments) {
    let words = segment.words;
    const env: Record<string, string> = {};
    for (;;) {
      while (words.length > 0 && (KEYWORDS.has(words[0]) || ASSIGNMENT.test(words[0]))) {
        const [name, ...value] = words[0].split("=");
        if (value.length > 0) env[name] = value.join("=");
        words = words.slice(1);
      }
      if (words.length === 0) break;
      const next = unwrap(words);
      if (next === undefined) break;
      if ("script" in next) {
        result.push(...commands(next.script, dir, ctx, depth + 1));
        words = [];
        break;
      }
      words = next.words;
    }
    if (words.length === 0) {
      if (Object.keys(env).length > 0) result.push({ words, env, cwd: dir, stdin: [], redirects: [], source: src });
      continue;
    }
    if (words[0] === "cd" || words[0] === "pushd") {
      const target = words[1] === undefined ? ctx.home : resolveWord(words[1], dir, ctx.home, ctx.tmpDirs[0]);
      if (target !== undefined) dir = target;
      continue;
    }
    result.push({ words, env, cwd: dir, stdin: segment.stdin, redirects: segment.redirects, source: src });
  }
  return result;
}

/** Words that do not start with `-`, skipping the values of the options in `withValue`. */
function positionals(words: string[], withValue = new Set<string>()): string[] {
  const result: string[] = [];
  let afterDashes = false;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (afterDashes || !word.startsWith("-") || word === "-") result.push(word);
    else if (word === "--") afterDashes = true;
    else if (withValue.has(word)) i++;
  }
  return result;
}

// ---------------------------------------------------------------------------------------------------------------
// gh and tailscale: accounts and repository settings are the owner's.

const GH_AUTH_BLOCKED = new Set(["switch", "login", "logout", "refresh"]);
const GH_REPO_BLOCKED = new Set(["edit", "delete", "rename", "archive", "unarchive"]);
const GH_VALUES = new Set(["-R", "--repo", "-X", "--method", "-H", "--header", "-f", "-F", "--field", "--raw-field"]);

function checkGh(cmd: Command): string | undefined {
  const [group, action] = positionals(cmd.words.slice(1), GH_VALUES);
  if (group === "auth" && GH_AUTH_BLOCKED.has(action)) {
    return `\`gh auth ${action}\` changes the GitHub account: that is the human's. Ask them to run it. To use another account for one command, prefix it with GH_TOKEN="$(gh auth token --user <account>)".`;
  }
  if (group === "pr" && action === "merge") {
    return "Merging a pull request is the owner's decision: leave it to them (report the PR link instead).";
  }
  if (group === "repo" && GH_REPO_BLOCKED.has(action)) {
    return `\`gh repo ${action}\` changes repository settings: that is the owner's. Tell them what to change.`;
  }
  if ((group === "secret" || group === "variable") && ["set", "delete", "remove"].includes(action)) {
    return `\`gh ${group} ${action}\` changes repository settings: that is the owner's. Tell them what to change.`;
  }
  if (group === "api") {
    const words = cmd.words;
    let method = "GET";
    words.forEach((word, i) => {
      if (word === "-X" || word === "--method") method = words[i + 1] ?? method;
      else if (word.startsWith("--method=")) method = word.slice("--method=".length);
      else if (/^-X[A-Za-z]+$/.test(word)) method = word.slice(2);
    });
    const endpoint = words.find((w) => /^\/?repos\//.test(w));
    if (endpoint && ["PATCH", "PUT", "DELETE"].includes(method.toUpperCase())) {
      return `\`gh api -X ${method.toUpperCase()} ${endpoint}\` changes the repository (merges and settings are the owner's). Read with GET, and tell the owner what to change.`;
    }
  }
  return undefined;
}

const TAILSCALE_BLOCKED = new Set(["up", "down", "login", "logout", "switch"]);

function checkTailscale(cmd: Command): string | undefined {
  const [action] = positionals(cmd.words.slice(1), new Set(["--socket"]));
  if (TAILSCALE_BLOCKED.has(action)) {
    return `\`tailscale ${action}\` changes the machine's network login: that is the human's. Give them the command to run.`;
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// git: no pushes to main, no force-push, no bypassing the git hooks.

const GIT_VALUES = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env"]);
const PUSH_VALUES = new Set(["--repo", "-o", "--push-option", "--receive-pack", "--exec"]);
const COMMIT_VALUES = new Set(["-m", "--message", "-F", "--file", "-C", "-c", "-t", "--template", "--author"]);

const MAIN_MESSAGE = `Pushing to ${DEFAULT_BRANCH} is the owner's: push your own branch and open a pull request.`;

function parseGit(cmd: Command): { dir: string; config: string[]; sub: string | undefined; args: string[] } {
  let dir = cmd.cwd;
  const config: string[] = [];
  let i = 1;
  while (i < cmd.words.length && cmd.words[i].startsWith("-")) {
    const word = cmd.words[i];
    if (word === "-C") dir = resolveWord(cmd.words[i + 1] ?? ".", dir, "", "") ?? dir;
    if (word === "-c") config.push(cmd.words[i + 1] ?? "");
    i += GIT_VALUES.has(word) ? 2 : 1;
  }
  return { dir, config, sub: cmd.words[i], args: cmd.words.slice(i + 1) };
}

function checkGitHooksBypass(git: ReturnType<typeof parseGit>): string | undefined {
  const bypass =
    "Git hooks (lefthook) are the project's checks: never skip or disable them. Fix what they report; if a hook is wrong, tell the human.";
  if (git.config.some((c) => /^core\.hookspath=/i.test(c))) return bypass;
  if (git.sub === "config" && git.args.some((a) => a.toLowerCase() === "core.hookspath")) {
    const reading = git.args.every(
      (a) => a.toLowerCase() === "core.hookspath" || ["--get", "--local", "--global", "--show-origin"].includes(a),
    );
    if (!reading) return bypass;
  }
  const flags: string[] = [];
  for (let i = 0; i < git.args.length && git.args[i] !== "--"; i++) {
    if (git.args[i].startsWith("-")) flags.push(git.args[i]);
    if (git.sub === "commit" && COMMIT_VALUES.has(git.args[i])) i++;
  }
  if (flags.includes("--no-verify")) return bypass;
  if (git.sub === "commit" && flags.some((f) => /^-[a-zA-Z]*n[a-zA-Z]*$/.test(f))) return bypass;
  return undefined;
}

function checkGitPush(git: ReturnType<typeof parseGit>, ctx: BashContext): string | undefined {
  if (git.sub !== "push") return undefined;
  let force = false;
  const rest: string[] = [];
  for (let i = 0; i < git.args.length; i++) {
    const arg = git.args[i];
    if (arg === "--") {
      rest.push(...git.args.slice(i + 1));
      break;
    }
    if (!arg.startsWith("-")) rest.push(arg);
    else if (arg === "--force" || arg === "--mirror" || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(arg)) force = true;
    else if (arg === "--all" || arg === "--branches")
      return MAIN_MESSAGE.replace("Pushing to", `\`git push ${arg}\` pushes every branch, including`);
    else if (PUSH_VALUES.has(arg)) i++;
  }
  const refspecs = rest.slice(1);
  const forceMessage =
    "Force-pushing rewrites the remote branch: use `git push --force-with-lease` on your own branch (never main).";
  if (force) return forceMessage;
  if (refspecs.some((r) => r.startsWith("+"))) return forceMessage;
  const current = () => ctx.currentBranch(git.dir);
  const destinations =
    refspecs.length === 0
      ? [current()]
      : refspecs.map((refspec) => {
          const dst = refspec.includes(":") ? refspec.slice(refspec.indexOf(":") + 1) : refspec;
          return dst === "HEAD" || dst === "@" ? current() : dst.replace(/^refs\/heads\//, "");
        });
  if (destinations.includes(DEFAULT_BRANCH)) return MAIN_MESSAGE;
  return undefined;
}

function checkGit(cmd: Command, ctx: BashContext): string | undefined {
  const git = parseGit(cmd);
  return checkGitHooksBypass(git) ?? checkGitPush(git, ctx);
}

function checkLefthook(cmd: Command): string | undefined {
  const off = (value: string | undefined) => value === "0" || value === "false";
  if (off(cmd.env.LEFTHOOK) || (cmd.words[0] === "export" && cmd.words.some((w) => /^LEFTHOOK=(0|false)$/.test(w)))) {
    return "LEFTHOOK=0 disables the git hooks, which are the project's checks: never disable them. Fix what they report.";
  }
  if (basename(cmd.words[0] ?? "") === "lefthook" && cmd.words[1] === "uninstall") {
    return "The git hooks are the project's checks: never uninstall them.";
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// drizzle-kit push: it diffs the live database and would drop the FTS5 tables the schema does not describe.

const DRIZZLE_PUSH_MESSAGE =
  "`drizzle-kit push` diffs the live database against the Drizzle schema and would drop the FTS5 virtual tables (and their shadow tables) that the schema does not describe. Generate a migration instead (`npm run db:generate -w @shipwake/backend`) and apply it with the Shipwake CLI.";

function runsDrizzlePush(cmd: Command): boolean {
  return basename(cmd.words[0]) === "drizzle-kit" && positionals(cmd.words.slice(1))[0] === "push";
}

const RUNNERS = new Set(["npm", "pnpm", "yarn", "bun"]);
const RUN_VALUES = new Set(["-w", "--workspace", "--prefix", "--filter", "-F", "--cwd"]);

/** The script an `npm run <name>` (or pnpm, yarn, bun) runs, if any. */
function npmScriptName(cmd: Command): string | undefined {
  if (!RUNNERS.has(basename(cmd.words[0]))) return undefined;
  const [sub, name] = positionals(cmd.words.slice(1), RUN_VALUES);
  return ["run", "run-script", "rum", "urn"].includes(sub) ? name : undefined;
}

function checkDrizzle(cmd: Command, ctx: BashContext, depth: number): string | undefined {
  if (runsDrizzlePush(cmd)) return DRIZZLE_PUSH_MESSAGE;
  const script = npmScriptName(cmd);
  if (script === undefined || depth >= MAX_DEPTH) return undefined;
  for (const body of ctx.npmScripts(script)) {
    for (const inner of commands(body, cmd.cwd, ctx, depth + 1)) {
      if (checkDrizzle(inner, ctx, depth + 1) !== undefined) {
        return `\`npm run ${script}\` runs drizzle-kit push. ${DRIZZLE_PUSH_MESSAGE}`;
      }
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// sqlite3: writes only to databases under the repository's .dev/ folder or the temp folder.

const SQLITE_VALUES = new Set(
  [
    "cmd",
    "init",
    "separator",
    "newline",
    "nullvalue",
    "vfs",
    "maxsize",
    "mmap",
    "pagecache",
    "lookaside",
    "heap",
  ].flatMap((o) => [`-${o}`, `--${o}`]),
);
const WRITING_SQL =
  /\b(insert|update|delete|drop|alter|create|replace|vacuum|reindex|analyze)\b|\bpragma\s+[\w.]+\s*=|(^|[\s;])\.(import|restore|read|load|clone|save|backup)\b/i;

function checkSqlite(cmd: Command, ctx: BashContext): string | undefined {
  if (!/^sqlite3?$/.test(basename(cmd.words[0]))) return undefined;
  const args = cmd.words.slice(1);
  if (args.some((a) => a === "-readonly" || a === "--readonly")) return undefined;
  const sql: string[] = [];
  args.forEach((a, i) => {
    if (a === "-cmd" || a === "--cmd") sql.push(args[i + 1] ?? "");
  });
  const [database, ...statements] = positionals(args, SQLITE_VALUES);
  sql.push(...statements, ...cmd.stdin);
  if (database === undefined || database === ":memory:" || database === "") return undefined;
  const path = resolveWord(database, cmd.cwd, ctx.home, ctx.tmpDirs[0]);
  const allowed =
    path !== undefined &&
    ((ctx.worktreeRoot !== undefined && isInside(path, join(ctx.worktreeRoot, ".dev"))) ||
      ctx.tmpDirs.some((tmp) => isStrictlyInside(path, tmp)));
  if (allowed) return undefined;
  const fromFile = cmd.redirects.some((r) => r.op === "<");
  const text = sql.length > 0 ? sql.join("\n") : fromFile ? undefined : cmd.source;
  if (text !== undefined && !WRITING_SQL.test(text)) return undefined;
  const why = text === undefined ? "reads SQL from a file the guard cannot see" : "writes";
  return `This sqlite3 command ${why} to ${database}, outside the repository's .dev/ folder and the temp folder. The Shipwake database is written only through the Shipwake CLI (\`shipwake add\`, \`shipwake tech merge\`, …); for experiments copy it into .dev/ or the temp folder, or open it with -readonly.`;
}

// ---------------------------------------------------------------------------------------------------------------
// rm -r: only inside the worktree (not its root or .git) or the temp folder.

function checkRm(cmd: Command, ctx: BashContext): string | undefined {
  if (basename(cmd.words[0]) !== "rm") return undefined;
  const args = cmd.words.slice(1);
  const dashes = args.indexOf("--");
  const flags = (dashes === -1 ? args : args.slice(0, dashes)).filter((a) => a.startsWith("-") && a !== "-");
  if (!flags.some((f) => f === "--recursive" || /^-[a-zA-Z]*[rR]/.test(f))) return undefined;
  for (const target of positionals(args)) {
    const path = resolveWord(target, cmd.cwd, ctx.home, ctx.tmpDirs[0]);
    const refuse = (why: string) =>
      `\`rm -r ${target}\` ${why}. Recursive deletes are allowed only inside the current worktree (not its root or .git) and the temp folder.`;
    if (path === undefined)
      return refuse("uses a variable or command substitution the guard cannot resolve: use a literal path");
    if (isInside(ctx.home, path)) return refuse("would delete the home folder");
    if (/(^|[/\\])\.git([/\\]|$)/.test(path)) return refuse("would delete git data");
    if (ctx.worktreeRoot !== undefined && isInside(ctx.worktreeRoot, path))
      return refuse("would delete the whole worktree");
    const inWorktree = ctx.worktreeRoot !== undefined && isStrictlyInside(path, ctx.worktreeRoot);
    if (!inWorktree && !ctx.tmpDirs.some((tmp) => isStrictlyInside(path, tmp))) {
      return refuse("targets a path outside the worktree and the temp folder");
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// The customer denylist: printing it would put the owner's client names in the agent's transcript.

function checkDenylist(cmd: Command): string | undefined {
  const named = (word: string) => basename(word) === "shipwake-denylist.txt";
  return cmd.words.some(named) || cmd.redirects.some((r) => named(r.target)) ? DENYLIST_MESSAGE : undefined;
}

/** The reason to block `command`, or undefined to let it run. */
export function checkBash(command: string, ctx: BashContext): string | undefined {
  for (const cmd of commands(command, ctx.cwd, ctx)) {
    const reason = checkLefthook(cmd);
    if (reason !== undefined) return reason;
    if (cmd.words.length === 0) continue;
    const program = basename(cmd.words[0]);
    const found =
      (program === "gh" ? checkGh(cmd) : undefined) ??
      (program === "tailscale" ? checkTailscale(cmd) : undefined) ??
      (program === "git" ? checkGit(cmd, ctx) : undefined) ??
      checkDenylist(cmd) ??
      checkDrizzle(cmd, ctx, 0) ??
      checkSqlite(cmd, ctx) ??
      checkRm(cmd, ctx);
    if (found !== undefined) return found;
  }
  return undefined;
}
