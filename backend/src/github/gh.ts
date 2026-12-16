// Every GitHub call goes through the gh CLI the developer already uses. Calls are retried on GitHub rate limits and
// search calls are spaced out (search allows 30 requests per minute).
import { spawnSync } from "node:child_process";
import { z } from "zod";

/** Run `gh <args>` and return its parsed JSON output (`[]` when empty). */
export type Gh = (args: string[]) => unknown;

/** One raw `gh` run. */
export type GhRun = (args: string[]) => {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error | undefined;
};

export class GhError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GhError";
  }
}

/** A token for `account`, to act as it without switching gh's active account. */
function ghToken(account: string): string | null {
  if (!account) return null;
  const p = spawnSync("gh", ["auth", "token", "--user", account], { encoding: "utf8" });
  return p.status === 0 ? p.stdout.trim() || null : null;
}

export interface GhOptions {
  run?: GhRun;
  /** Blocking sleep (the wrapper is synchronous). */
  sleep?: (ms: number) => void;
  now?: () => number;
  log?: (line: string) => void;
  /** Longest total wait for one call before a rate limit is reported as an error. */
  maxWaitMs?: number;
  /** Minimum gap between two search API calls. */
  searchIntervalMs?: number;
}

const sleepSync = (ms: number) => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};
const RATE_LIMITED = /secondary rate limit|rate limit (already )?exceeded|HTTP 429|abuse detection/i;

/** `gh api -i` output: status code, lower-case headers, body. Other output is all body. */
function splitHeaders(stdout: string): { status: number | null; headers: Record<string, string>; body: string } {
  if (!stdout.startsWith("HTTP/")) return { status: null, headers: {}, body: stdout };
  const m = /\r?\n\r?\n/.exec(stdout);
  const head = m ? stdout.slice(0, m.index) : stdout;
  const body = m ? stdout.slice(m.index + m[0].length) : "";
  const [statusLine = "", ...lines] = head.split(/\r?\n/);
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return { status: Number(statusLine.split(" ")[1]) || null, headers, body };
}

const isSearch = (args: string[]) =>
  args[0] === "search" || (args[0] === "api" && args.some((a) => /^\/?search\//.test(a)));

/**
 * `gh <args>` as `account`, via GH_TOKEN, without switching the active gh account. Rate-limited calls (403/429) are
 * retried after `retry-after`, the primary limit's reset, or 60 s doubling, up to `maxWaitMs` in total per call;
 * other errors fail at once. Search calls are spaced `searchIntervalMs` apart.
 */
export function makeGh(account = "", opts: GhOptions = {}): Gh {
  let run = opts.run;
  if (!run) {
    const token = ghToken(account);
    const env = token ? { ...process.env, GH_TOKEN: token } : process.env;
    run = (args) => spawnSync("gh", args, { encoding: "utf8", env, maxBuffer: 256 * 1024 * 1024 });
  }
  const exec = run;
  const {
    sleep = sleepSync,
    now = Date.now,
    log = (line: string) => console.error(line),
    maxWaitMs = 300_000,
    searchIntervalMs = 2_100,
  } = opts;
  let lastSearch = -Infinity;
  return (args) => {
    const paginate = args.includes("--paginate");
    // headers (retry-after, rate limit reset) are only available from `gh api -i` on single requests
    const withHeaders = args[0] === "api" && !paginate && !args.includes("-i") && !args.includes("--include");
    const callArgs = withHeaders ? ["api", "-i", ...args.slice(1)] : args;
    const search = isSearch(args);
    let waited = 0;
    let backoff = 60_000;
    for (;;) {
      if (search) {
        const gap = lastSearch + searchIntervalMs - now();
        if (gap > 0) sleep(gap);
        lastSearch = now();
      }
      const p = exec(callArgs);
      if (p.error) throw new GhError(`gh not available: ${p.error.message}`);
      const { status, headers, body } = withHeaders
        ? splitHeaders(p.stdout)
        : { status: null, headers: {} as Record<string, string>, body: p.stdout };
      if (p.status === 0) {
        const text = body.trim();
        if (!text) return [];
        if (args[0] === "api" && paginate)
          return (JSON.parse(`[${text.replace(/\]\s*\[/g, "],[")}]`) as unknown[][]).flat();
        return JSON.parse(text) as unknown;
      }
      const failure = `gh ${args.slice(0, 3).join(" ")}… failed: ${p.stderr.trim().slice(0, 500)}`;
      const limited =
        status === 429 || ((status === null || status === 403) && RATE_LIMITED.test(`${p.stderr}\n${body}`));
      if (!limited || waited >= maxWaitMs) throw new GhError(failure);
      let wait: number;
      const retryAfter = Number(headers["retry-after"]);
      if (headers["retry-after"] && Number.isFinite(retryAfter)) wait = retryAfter * 1000;
      else if (headers["x-ratelimit-remaining"] === "0" && headers["x-ratelimit-reset"]) {
        wait = Number(headers["x-ratelimit-reset"]) * 1000 - now() + 1000;
      } else {
        wait = backoff;
        backoff *= 2;
      }
      wait = Math.min(Math.max(wait, 1000), maxWaitMs - waited);
      log(`GitHub rate limit, waiting ${Math.round(wait / 1000)} s…`);
      sleep(wait);
      waited += wait;
    }
  };
}

const accountsSchema = z.object({
  hosts: z
    .record(z.string(), z.array(z.object({ login: z.string(), active: z.boolean().optional(), state: z.string() })))
    .optional(),
});

/** The GitHub accounts gh is logged in with. */
export function ghAccounts(): { login: string; active: boolean; state: string }[] {
  const p = spawnSync("gh", ["auth", "status", "--json", "hosts"], { encoding: "utf8" });
  if (p.status !== 0 || !p.stdout.trim()) return [];
  const parsed = accountsSchema.safeParse(JSON.parse(p.stdout));
  if (!parsed.success) return [];
  return (parsed.data.hosts?.["github.com"] ?? []).map((a) => ({ login: a.login, active: !!a.active, state: a.state }));
}
