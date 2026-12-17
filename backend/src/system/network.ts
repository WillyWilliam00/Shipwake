// Where the web server listens. With Tailscale: 127.0.0.1 and the Tailscale IPv4, callers identified with
// `tailscale whois`. Without it (or with --local, or config network = "local"): 127.0.0.1 only, and the loopback
// caller is the owner; there are no readers.
import type { NetworkSetting } from "@shipwake/shared";
import { ipv4, selfInfo, TailscaleError, type SelfInfo } from "./tailscale.ts";

interface Listen {
  /** Addresses the server binds. */
  addresses: string[];
  /** Host header names the server answers to (DNS rebinding guard). */
  hosts: string[];
  /** Names its URLs use. */
  hostnames: string[];
}

export type Network =
  | ({ mode: "local"; reason: "flag" | "config" | "no-tailscale"; detail: string } & Listen)
  | ({ mode: "tailscale"; ip: string; self: SelfInfo } & Listen);

export interface NetworkEnv {
  ipv4?: () => string;
  selfInfo?: () => SelfInfo;
}

const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

/** Decide the mode. Throws TailscaleError only when the setting is "tailscale" and Tailscale is not running. */
export function resolveNetwork(setting: NetworkSetting, opts: { local?: boolean } = {}, env: NetworkEnv = {}): Network {
  const local = (reason: "flag" | "config" | "no-tailscale", detail: string): Network => ({
    mode: "local",
    reason,
    detail,
    addresses: ["127.0.0.1"],
    hosts: LOCAL_HOSTS,
    hostnames: ["localhost"],
  });
  if (opts.local) return local("flag", "--local");
  if (setting === "local") return local("config", 'network = "local" in the config');
  let ip: string;
  try {
    ip = (env.ipv4 ?? ipv4)();
  } catch (e) {
    if (setting === "tailscale" || !(e instanceof TailscaleError)) throw e;
    return local("no-tailscale", e.message);
  }
  let self: SelfInfo;
  try {
    self = (env.selfInfo ?? selfInfo)();
  } catch {
    self = { ip, dns_name: "", host: "", login: "" };
  }
  const hosts = [
    ...LOCAL_HOSTS,
    ip,
    self.host.toLowerCase(),
    self.dns_name.toLowerCase(),
    self.dns_name.split(".")[0].toLowerCase(),
  ];
  return {
    mode: "tailscale",
    ip,
    self,
    addresses: ["127.0.0.1", ip],
    hosts: [...new Set(hosts.filter(Boolean))],
    hostnames: [self.dns_name, ip].filter(Boolean),
  };
}

export const urlsFor = (net: Network, port: number) => net.hostnames.map((h) => `http://${h}:${port}/`);

/** One line for doctor and the start banner. */
export function describeNetwork(net: Network, port: number): string {
  if (net.mode === "tailscale") return `Tailscale: reachable from your devices at ${urlsFor(net, port).join(" and ")}`;
  const why = net.reason === "no-tailscale" ? `Tailscale is not running (${net.detail})` : net.detail;
  return `local only: http://localhost:${port}/ on this machine (${why})`;
}
