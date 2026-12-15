// Where the web server listens. With Tailscale: 127.0.0.1 and the Tailscale IPv4, callers identified with
// `tailscale whois`. Without it (or with --local, or config network = "local"): 127.0.0.1 only, and the
// loopback caller is the owner; there are no readers.
import { ipv4, selfInfo, TailscaleError, type SelfInfo } from "./tailscale.ts";

/** Config `network`: auto uses Tailscale when it is running, local never does, tailscale requires it. */
export type NetworkSetting = "auto" | "local" | "tailscale";
export const NETWORK_SETTINGS: NetworkSetting[] = ["auto", "local", "tailscale"];

export type Network =
  | { mode: "local"; reason: "flag" | "config" | "no-tailscale"; detail: string; addresses: string[]; hosts: string[]; hostnames: string[] }
  | { mode: "tailscale"; ip: string; self: SelfInfo; addresses: string[]; hosts: string[]; hostnames: string[] };

export interface NetworkEnv { ipv4?: () => string; selfInfo?: () => SelfInfo }

const LOCAL_HOSTS = ["127.0.0.1", "localhost"];

/**
 * Decide the mode. Throws TailscaleError only when the setting is "tailscale" and Tailscale is not running.
 * `hosts` are the Host header names the server answers to (DNS rebinding guard), `hostnames` the ones its URLs use.
 */
export function resolveNetwork(setting: NetworkSetting, opts: { local?: boolean } = {}, env: NetworkEnv = {}): Network {
  const local = (reason: "flag" | "config" | "no-tailscale", detail: string): Network =>
    ({ mode: "local", reason, detail, addresses: ["127.0.0.1"], hosts: LOCAL_HOSTS, hostnames: ["localhost"] });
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
  try { self = (env.selfInfo ?? selfInfo)(); } catch { self = { ip, dns_name: "", host: "", login: "" }; }
  const hosts = [...LOCAL_HOSTS, ip, self.host.toLowerCase(), self.dns_name.toLowerCase(), self.dns_name.split(".")[0].toLowerCase()].filter(Boolean);
  return { mode: "tailscale", ip, self, addresses: ["127.0.0.1", ip], hosts: [...new Set(hosts)], hostnames: [self.dns_name, ip].filter(Boolean) };
}

export const urlsFor = (net: Network, port: number) => net.hostnames.map((h) => `http://${h}:${port}/`);

/** One line for doctor and the start banner. */
export function describeNetwork(net: Network, port: number): string {
  if (net.mode === "tailscale") return `Tailscale: reachable from your devices at ${urlsFor(net, port).join(" and ")}`;
  const why = net.reason === "no-tailscale" ? `Tailscale is not running (${net.detail})` : net.detail;
  return `local only: http://localhost:${port}/ on this machine (${why})`;
}
