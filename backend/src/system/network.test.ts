import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { tailscaleCheck } from "../services/doctor.ts";
import { tempDir, whois } from "../test-helpers.ts";
import { defaultConfig, loadConfig, saveConfig } from "./config.ts";
import { describeNetwork, resolveNetwork, urlsFor } from "./network.ts";
import { cachedWhois, decide, isLoopback, MAC_APP_CLI, tailscaleCli, TailscaleError } from "./tailscale.ts";

const down = () => {
  throw new TailscaleError("tailscale is not installed");
};
const up = {
  ipv4: () => "100.64.0.9",
  selfInfo: () => ({ ip: "100.64.0.9", dns_name: "devbox.example.ts.net", host: "devbox", login: "owner@example.com" }),
};

describe("network mode", () => {
  it("falls back to local only without Tailscale; with it, listens on the Tailscale IP too", () => {
    const local = resolveNetwork("auto", {}, { ipv4: down });
    expect(local).toMatchObject({ mode: "local", reason: "no-tailscale", addresses: ["127.0.0.1"] });
    expect(urlsFor(local, 8790)).toEqual(["http://localhost:8790/"]);
    expect(describeNetwork(local, 8790)).toMatch(/^local only: http:\/\/localhost:8790\/ .*Tailscale is not running/);
    const ts = resolveNetwork("auto", {}, up);
    expect(ts.mode).toBe("tailscale");
    expect(ts.addresses).toEqual(["127.0.0.1", "100.64.0.9"]);
    expect(urlsFor(ts, 8790)).toEqual(["http://devbox.example.ts.net:8790/", "http://100.64.0.9:8790/"]);
    expect(ts.hosts).toEqual(["127.0.0.1", "localhost", "100.64.0.9", "devbox", "devbox.example.ts.net"]);
  });

  it('never uses Tailscale with --local or network = "local"; network = "tailscale" requires it', () => {
    expect(resolveNetwork("auto", { local: true }, up).mode).toBe("local");
    expect(resolveNetwork("local", {}, up).mode).toBe("local");
    expect(() => resolveNetwork("tailscale", {}, { ipv4: down })).toThrow(TailscaleError);
    expect(resolveNetwork("tailscale", {}, up).mode).toBe("tailscale");
  });

  it("saves the setting in the config; an unknown value means auto", () => {
    const path = join(tempDir(), "net.toml");
    saveConfig({ ...defaultConfig(), network: "local" }, path);
    expect(loadConfig(path).network).toBe("local");
    writeFileSync(path, 'network = "everywhere"\n');
    expect(loadConfig(path).network).toBe("auto");
    expect(() => saveConfig({ ...defaultConfig(), network: "everywhere" as "auto" }, path)).toThrow();
  });

  it("reports Tailscale as optional in doctor unless the config requires it", () => {
    const missing = tailscaleCheck("auto", down);
    expect(missing).toMatchObject({ ok: false, required: false });
    expect(missing.detail).toMatch(/Optional.*localhost.*other devices/);
    expect(tailscaleCheck("tailscale", down).required).toBe(true);
    expect(tailscaleCheck("local", down).ok).toBe(true);
    expect(tailscaleCheck("auto", () => "100.64.0.9").detail).toMatch(/reachable from your other devices/);
  });
});

const role = (ip: string, others: "read" | "none" = "read", ownerLogin = "Owner@Example.com") =>
  decide(ip, { ownerLogin, others, whois })[0];

describe("roles in Tailscale mode", () => {
  it("makes loopback and the owner's untagged devices the owner (login compared case-insensitively)", () => {
    expect([role("127.0.0.1"), role("::1"), role("::ffff:127.0.0.1")]).toEqual(["owner", "owner", "owner"]);
    expect(isLoopback("100.64.0.1")).toBe(false);
    expect([role("100.64.0.1"), role("::ffff:100.64.0.1")]).toEqual(["owner", "owner"]);
    expect(role("100.64.0.1", "read", "")).toBe("reader");
  });

  it("lets other users and tagged devices read, or nothing; unidentified callers get nothing", () => {
    expect([role("100.64.0.2"), role("100.64.0.2", "none")]).toEqual(["reader", "none"]);
    expect([role("100.64.0.3", "read", "tagged-devices"), role("100.64.0.3", "none", "tagged-devices")]).toEqual([
      "reader",
      "none",
    ]);
    expect([role("100.64.9.9"), role("100.64.0.4")]).toEqual(["none", "none"]);
  });

  it("caches whois answers", () => {
    let n = 0;
    const cached = cachedWhois(60_000, (ip) => (n++, whois(ip)));
    cached("100.64.0.1");
    cached("100.64.0.1");
    expect(n).toBe(1);
  });

  it("finds the tailscale CLI on PATH, or inside the macOS app", () => {
    const appExists = (p: string) => p === MAC_APP_CLI;
    const none = () => null;
    expect(tailscaleCli({ platform: "linux", which: () => "/usr/bin/tailscale", exists: appExists })).toBe(
      "/usr/bin/tailscale",
    );
    expect(tailscaleCli({ platform: "darwin", which: none, exists: appExists })).toBe(MAC_APP_CLI);
    expect(tailscaleCli({ platform: "darwin", which: none, exists: () => false })).toBeNull();
    expect(tailscaleCli({ platform: "linux", which: none, exists: appExists })).toBeNull();
  });
});
