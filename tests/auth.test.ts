import assert from "node:assert/strict";
import { test } from "node:test";
import { cachedWhois, decide, isLoopback, MAC_APP_CLI, tailscaleCli, type Who } from "../src/tailscale.ts";

const people: Record<string, Who> = {
  "100.64.0.1": { login: "owner@example.com", name: "Owner", node: "laptop", tags: [] },
  "100.64.0.2": { login: "friend@example.com", name: "Friend", node: "phone", tags: [] },
  "100.64.0.3": { login: "tagged-devices", name: "", node: "ci-runner", tags: ["tag:ci"] },
  "100.64.0.4": { login: "", name: "", node: "", tags: [] },
};
const whois = (ip: string) => {
  if (!(ip in people)) throw new Error("no such peer");
  return people[ip];
};
const role = (ip: string, others: "read" | "none" = "read", ownerLogin = "Owner@Example.com") => decide(ip, { ownerLogin, others, whois })[0];

test("loopback is always the owner", () => {
  assert.equal(role("127.0.0.1"), "owner");
  assert.equal(role("::1"), "owner");
  assert.equal(role("::ffff:127.0.0.1"), "owner");
  assert.ok(!isLoopback("100.64.0.1"));
});

test("the owner's devices get full access (login compared case-insensitively)", () => {
  assert.equal(role("100.64.0.1"), "owner");
  assert.equal(role("::ffff:100.64.0.1"), "owner");
});

test("other tailnet users read, or get nothing when configured", () => {
  assert.equal(role("100.64.0.2"), "reader");
  assert.equal(role("100.64.0.2", "none"), "none");
});

test("tagged devices are never the owner", () => {
  assert.equal(role("100.64.0.3", "read", "tagged-devices"), "reader");
  assert.equal(role("100.64.0.3", "none", "tagged-devices"), "none");
});

test("unknown or unidentifiable callers get nothing", () => {
  assert.equal(role("100.64.9.9"), "none");
  assert.equal(role("100.64.0.4"), "none");
});

test("without a saved owner nobody but loopback is the owner", () => {
  assert.equal(role("100.64.0.1", "read", ""), "reader");
});

test("whois results are cached", () => {
  let n = 0;
  const cached = cachedWhois(60_000, (ip) => (n++, whois(ip)));
  cached("100.64.0.1");
  cached("100.64.0.1");
  assert.equal(n, 1);
});

test("the tailscale CLI is found on PATH, or inside the macOS app", () => {
  const noPath = () => null;
  const appExists = (p: string) => p === MAC_APP_CLI;
  assert.equal(tailscaleCli({ platform: "linux", which: () => "/usr/bin/tailscale", exists: appExists }), "/usr/bin/tailscale");
  assert.equal(tailscaleCli({ platform: "darwin", which: () => "/opt/homebrew/bin/tailscale", exists: appExists }), "/opt/homebrew/bin/tailscale");
  assert.equal(tailscaleCli({ platform: "darwin", which: noPath, exists: appExists }), MAC_APP_CLI);
  assert.equal(tailscaleCli({ platform: "darwin", which: noPath, exists: () => false }), null);
  assert.equal(tailscaleCli({ platform: "linux", which: noPath, exists: appExists }), null);
});
