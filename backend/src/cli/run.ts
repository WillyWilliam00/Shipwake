// What every command shares: exit codes, --json output, the database, and how errors are reported.
import { closeDb, openDb, type Db } from "../db/client.ts";
import { GhError } from "../github/gh.ts";
import { ShipwakeError } from "../services/errors.ts";
import { dbPath, demoDbPath } from "../system/config.ts";
import { TailscaleError } from "../system/tailscale.ts";

/** Exit codes: 0 ok, 1 error, 2 usage/validation, 3 needs attention (doctor found problems, search found nothing). */
export const OK = 0;
export const ERROR = 1;
export const USAGE = 2;
export const ATTENTION = 3;

export class UsageError extends Error {}

/** `--json` prints `data` as JSON on stdout; otherwise `text` (when given). Errors go to stderr, or as `{ error }`. */
class Out {
  readonly json: boolean;
  constructor(json: boolean) {
    this.json = json;
  }

  emit(data: unknown, text?: string): void {
    if (this.json) console.log(JSON.stringify(data, null, 2));
    else if (text !== undefined) console.log(text);
  }

  /** Report an error and return its exit code. */
  error(message: string, code = ERROR, extra: Record<string, unknown> = {}): number {
    if (this.json) console.log(JSON.stringify({ error: message, ...extra }, null, 2));
    else console.error(`shipwake: ${message}`);
    return code;
  }
}

/** The global options, accepted before or after the command. */
interface Globals {
  json?: boolean;
  demo?: boolean;
  db?: string;
}

export interface Cli {
  out: Out;
  globals: Globals;
  /** The database file: --db, the demo database with --demo, else SHIPWAKE_DB or the usual path. */
  dbFile: string;
  /** The database, opened (and migrated) on first use and closed when the command ends. */
  db: () => Db;
}

let exitCode = OK;
export const lastExitCode = () => exitCode;

/** Run a command's body with the CLI context and record its exit code; errors become messages and codes. */
export async function run(
  cmd: { optsWithGlobals(): object },
  body: (cli: Cli) => number | Promise<number>,
): Promise<void> {
  const globals = cmd.optsWithGlobals() as Globals;
  const out = new Out(!!globals.json);
  const dbFile = globals.db ?? (globals.demo ? demoDbPath() : dbPath());
  let db: Db | undefined;
  const cli: Cli = { out, globals, dbFile, db: () => (db ??= openDb(dbFile)) };
  try {
    exitCode = await body(cli);
  } catch (e) {
    exitCode = report(out, e);
  } finally {
    if (db) closeDb(db);
  }
}

function report(out: Out, e: unknown): number {
  if (e instanceof UsageError) return out.error(e.message, USAGE);
  if (e instanceof ShipwakeError) {
    const code = e.code === "invalid" ? USAGE : ERROR;
    return e.details ? out.error(e.message, code, { errors: e.details }) : out.error(e.message, code);
  }
  if (e instanceof GhError || e instanceof TailscaleError) return out.error(e.message);
  if (process.env.SHIPWAKE_DEBUG) console.error(e);
  return out.error((e as Error).message);
}

/** A positive integer option, or undefined. */
export function intOpt(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new UsageError(`--${name} must be a positive integer`);
  return n;
}

/** Values of a repeatable option; each may also hold a comma-separated list. */
export function list(...values: (string[] | undefined)[]): string[] {
  return values
    .flatMap((v) => v ?? [])
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter(Boolean);
}

/** Collects a repeatable option's values. */
export const collectValues = (value: string, previous: string[] = []) => [...previous, value];
