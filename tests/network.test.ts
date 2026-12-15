// Local-only mode (no Tailscale, --local, network = "local") and Tailscale mode.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { defaultConfig, loadConfig, saveConfig } from "../src/config.ts";
import { tailscaleCheck } from "../src/doctor.ts";
import { describeNetwork, resolveNetwork, urlsFor } from "../src/network.ts";
import { App, serve } from "../src/server.ts";
import { TailscaleError } from "../src/tailscale.ts";

const dir = mkdtempSync(join(tmpdir(), "devlog-net-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const down = () => { throw new TailscaleError("tailscale is not installed"); };
const up = { ipv4: () => "100.64.0.9", selfInfo: () => ({ ip: "100.64.0.9", dns_name: "devbox.example.ts.net", host: "devbox", login: "owner@example.com" }) };

test("without Tailscale devlog falls back to local only; with it, it listens on the Tailscale IP too", () => {
  const local = resolveNetwork("auto", {}, { ipv4: down });
  assert.equal(local.mode, "local");
  assert.equal(local.mode === "local" && local.reason, "no-tailscale");
  assert.deepEqual(local.addresses, ["127.0.0.1"]);
  assert.deepEqual(urlsFor(local, 8790), ["http://localhost:8790/"]);
  assert.match(describeNetwork(local, 8790), /^local only: http:\/\/localhost:8790\/ .*Tailscale is not running/);

  const ts = resolveNetwork("auto", {}, up);
  assert.equal(ts.mode, "tailscale");
  assert.deepEqual(ts.addresses, ["127.0.0.1", "100.64.0.9"]);
  assert.deepEqual(urlsFor(ts, 8790), ["http://devbox.example.ts.net:8790/", "http://100.64.0.9:8790/"]);
  assert.deepEqual(ts.hosts, ["127.0.0.1", "localhost", "100.64.0.9", "devbox", "devbox.example.ts.net"]);
});

test("--local and network = \"local\" never use Tailscale; network = \"tailscale\" requires it", () => {
  assert.equal(resolveNetwork("auto", { local: true }, up).mode, "local");
  assert.equal(resolveNetwork("local", {}, up).mode, "local");
  assert.throws(() => resolveNetwork("tailscale", {}, { ipv4: down }), TailscaleError);
  assert.equal(resolveNetwork("tailscale", {}, up).mode, "tailscale");
});

test("the network setting is saved in the config and an unknown value means auto", () => {
  const path = join(dir, "net.toml");
  saveConfig({ ...defaultConfig(), network: "local" }, path);
  assert.equal(loadConfig(path).network, "local");
  saveConfig({ ...defaultConfig(), network: "everywhere" as any }, path);
  assert.equal(loadConfig(path).network, "auto");
});

test("in local mode loopback is the owner and nobody else gets in (no readers, no whois)", () => {
  let asked = 0;
  const app = new App({ dbFile: join(dir, "local.db"), cfgFile: join(dir, "none.toml"), network: "local", whois: () => (asked++, { login: "friend@example.com", name: "", node: "", tags: [] }) });
  try {
    assert.equal(app.role("127.0.0.1")[0], "owner");
    assert.equal(app.role("::ffff:127.0.0.1")[0], "owner");
    assert.equal(app.role("100.64.0.2")[0], "none");
    assert.equal(asked, 0);
  } finally {
    app.db.close();
  }
});

test("Tailscale is optional in doctor and the wizard unless the config requires it", () => {
  const missing = tailscaleCheck("auto", down);
  assert.equal(missing.ok, false);
  assert.equal(missing.required, false);
  assert.match(missing.detail, /Optional.*localhost.*other devices/);
  assert.equal(tailscaleCheck("tailscale", down).required, true);
  assert.equal(tailscaleCheck("local", down).ok, true);
  assert.match(tailscaleCheck("auto", () => "100.64.0.9").detail, /reachable from your other devices/);
});

test("a local-only server listens on 127.0.0.1 alone and answers as the owner", async () => {
  const port = await new Promise<number>((ok) => {
    const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as AddressInfo).port; s.close(() => ok(p)); });
  });
  const running = await serve({ dbFile: join(dir, "serve.db"), cfgFile: join(dir, "none.toml"), port, network: resolveNetwork("local") });
  try {
    assert.deepEqual(running.urls, [`http://localhost:${port}/`]);
    assert.deepEqual(running.servers.map((s) => (s.address() as AddressInfo).address), ["127.0.0.1"]);
    const me: any = await (await fetch(`http://127.0.0.1:${port}/api/me`)).json();
    assert.equal(me.role, "owner");
    assert.equal(me.network, "local");
    const setup: any = await (await fetch(`http://127.0.0.1:${port}/api/setup`)).json();
    assert.equal(setup.network, "local");
    assert.deepEqual(setup.urls, [`http://localhost:${port}/`]);
  } finally {
    await running.stop();
  }
});
