// Tailscale helpers and the web authorization decision. No tokens: callers are identified with `tailscale whois`.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isIP } from "node:net";
import type { Role, Who } from "@shipwake/shared";
import { z } from "zod";
import { which } from "./which.ts";

export class TailscaleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TailscaleError";
  }
}

/** The CLI inside the macOS app (App Store and standalone builds), used when `tailscale` is not on PATH. */
export const MAC_APP_CLI = "/Applications/Tailscale.app/Contents/MacOS/Tailscale";

/** Path of the tailscale CLI, or null when it cannot be found. */
export function tailscaleCli(
  env: { platform?: string; which?: (cmd: string) => string | null; exists?: (path: string) => boolean } = {},
): string | null {
  const { platform = process.platform, which: find = which, exists = existsSync } = env;
  const onPath = find("tailscale");
  if (onPath) return onPath;
  if (platform === "darwin" && exists(MAC_APP_CLI)) return MAC_APP_CLI;
  return null;
}

function ts(args: string[]): string {
  const cli = tailscaleCli();
  if (!cli) throw new TailscaleError("tailscale is not installed");
  const p = spawnSync(cli, args, { encoding: "utf8", timeout: 5000 });
  if (p.error) {
    const missing = (p.error as NodeJS.ErrnoException).code === "ENOENT";
    throw new TailscaleError(missing ? "tailscale is not installed" : `tailscale ${args[0]}: ${p.error.message}`);
  }
  if (p.status !== 0) throw new TailscaleError(p.stderr.trim() || `tailscale ${args[0]} failed`);
  return p.stdout;
}

/** This machine's Tailscale IPv4. */
export function ipv4(): string {
  const ip = ts(["ip", "-4"]).trim().split(/\s+/)[0];
  if (!ip) throw new TailscaleError("Tailscale has no IPv4 address (is it logged in and up?)");
  return ip;
}

export interface SelfInfo {
  ip: string;
  dns_name: string;
  host: string;
  /** Empty for tagged devices, which have no user. */
  login: string;
}

const statusSchema = z.object({
  Self: z
    .object({
      TailscaleIPs: z.array(z.string()).optional(),
      DNSName: z.string().optional(),
      HostName: z.string().optional(),
      UserID: z.union([z.number(), z.string()]).optional(),
      Tags: z.array(z.string()).nullish(),
    })
    .optional(),
  User: z.record(z.string(), z.object({ LoginName: z.string().optional() })).nullish(),
});

export function selfInfo(): SelfInfo {
  const st = statusSchema.parse(JSON.parse(ts(["status", "--json"])));
  const me = st.Self ?? {};
  const user = me.Tags?.length ? undefined : st.User?.[String(me.UserID)];
  return {
    ip: me.TailscaleIPs?.[0] ?? "",
    dns_name: (me.DNSName ?? "").replace(/\.$/, ""),
    host: me.HostName ?? "",
    login: user?.LoginName ?? "",
  };
}

export type Identity = Required<Who>;

const whoisSchema = z.object({
  UserProfile: z.object({ LoginName: z.string().optional(), DisplayName: z.string().optional() }).optional(),
  Node: z
    .object({ ComputedName: z.string().optional(), Name: z.string().optional(), Tags: z.array(z.string()).nullish() })
    .optional(),
});

function whois(ip: string): Identity {
  const data = whoisSchema.parse(JSON.parse(ts(["whois", "--json", ip])));
  return {
    login: data.UserProfile?.LoginName ?? "",
    name: data.UserProfile?.DisplayName ?? "",
    node: data.Node?.ComputedName ?? data.Node?.Name ?? "",
    tags: data.Node?.Tags ?? [],
  };
}

export function isLoopback(ip: string): boolean {
  const addr = ip.replace(/^::ffff:/, "");
  return (isIP(addr) === 4 && addr.startsWith("127.")) || addr === "::1";
}

export const LOCAL_WHO: Who = { login: "", name: "local", node: "localhost" };

/**
 * Role of a caller. Loopback and the owner's (untagged) devices are owner; other tailnet users and tagged devices
 * are readers, or nothing when `others` is "none". Anyone whois cannot identify gets nothing.
 */
export function decide(
  ip: string,
  opts: { ownerLogin: string; others: "read" | "none"; whois?: (ip: string) => Identity },
): [Role, Who] {
  if (isLoopback(ip)) return ["owner", LOCAL_WHO];
  let who: Identity;
  try {
    who = (opts.whois ?? whois)(ip.replace(/^::ffff:/, ""));
  } catch {
    return ["none", {}];
  }
  if (opts.ownerLogin && !who.tags.length && who.login.toLowerCase() === opts.ownerLogin.toLowerCase()) {
    return ["owner", who];
  }
  if (who.login || who.tags.length) return [opts.others === "read" ? "reader" : "none", who];
  return ["none", who];
}

/** One `tailscale whois` per device per minute, not per request. */
export function cachedWhois(ttlMs = 60_000, fn: (ip: string) => Identity = whois) {
  const cache = new Map<string, [number, Identity]>();
  return (ip: string): Identity => {
    const hit = cache.get(ip);
    if (hit && hit[0] > Date.now()) return hit[1];
    const value = fn(ip);
    cache.set(ip, [Date.now() + ttlMs, value]);
    return value;
  };
}
