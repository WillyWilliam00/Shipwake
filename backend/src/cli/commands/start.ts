import { createConnection } from "node:net";
import { existsSync } from "node:fs";
import { Command } from "@commander-js/extra-typings";
import { closeDb, openDb } from "../../db/client.ts";
import { serve } from "../../server/serve.ts";
import { buildDemo } from "../../services/demo.ts";
import { configPath, demoDbPath, loadConfig, saveConfig } from "../../system/config.ts";
import { resolveNetwork, urlsFor, type Network } from "../../system/network.ts";
import { versionInfo } from "../../system/release.ts";
import { selfInfo } from "../../system/tailscale.ts";
import { intOpt, OK, run } from "../run.ts";
import { untilStopped } from "./serve.ts";

function portBusy(port: number): Promise<boolean> {
  return new Promise((ok) => {
    const s = createConnection({ port, host: "127.0.0.1" });
    s.once("connect", () => {
      s.destroy();
      ok(true);
    });
    s.once("error", () => ok(false));
  });
}

export const startCommand = () =>
  new Command("start")
    .description(
      "create the config and database if missing and run Shipwake in the foreground (Ctrl+C stops it); with Tailscale " +
        "running it is reachable from your devices, otherwise (or with --local) from this machine only",
    )
    .option("--port <n>", "port (the config's, 8790 by default)")
    .option("--owner <login>", "Tailscale login of the owner (default: this machine's)")
    .option("--local", "listen on this machine only, even with Tailscale running")
    .action((opts, cmd) =>
      run(cmd, async ({ out, dbFile, globals }) => {
        const cfgFile = configPath();
        const created: string[] = [];
        if (!existsSync(cfgFile) && !globals.demo) {
          const cfg = loadConfig(cfgFile);
          try {
            cfg.owner_login = opts.owner ?? selfInfo().login;
          } catch {
            cfg.owner_login = opts.owner ?? "";
          }
          saveConfig(cfg, cfgFile);
          created.push(cfgFile);
        }
        if (globals.demo && !globals.db && !existsSync(demoDbPath())) buildDemo(demoDbPath());
        if (!existsSync(dbFile)) created.push(dbFile);
        closeDb(openDb(dbFile)); // creates and migrates (backing up an existing database first)
        const cfg = loadConfig(cfgFile);
        const port = intOpt(opts.port, "port") ?? cfg.port;
        let net: Network;
        try {
          net = resolveNetwork(cfg.network, { local: !!opts.local });
        } catch (e) {
          return out.error(
            `${(e as Error).message}. The config says network = "tailscale": start Tailscale (\`sudo tailscale up\`), ` +
              'or set network = "auto" (or run with --local) to use Shipwake from this machine only.',
          );
        }
        const page = cfg.setup_done || globals.demo ? "" : "setup";
        if (await portBusy(port)) {
          const urls = urlsFor(net, port).map((u) => u + page);
          out.emit(
            { running: true, urls, network: net.mode, created },
            `Shipwake is already running (in another terminal?): ${urls[0]}`,
          );
          return OK;
        }
        if (net.mode === "tailscale" && !cfg.owner_login && net.self.login && !globals.demo) {
          // set up without Tailscale, started with it now: this machine's login is the owner's
          saveConfig({ ...loadConfig(cfgFile), owner_login: net.self.login }, cfgFile);
        } else if (net.mode === "tailscale" && !cfg.owner_login && !globals.demo) {
          console.error(
            "warning: no owner Tailscale login detected (tagged device?). Only this machine has owner access; set " +
              "owner_login in the config or use --owner.",
          );
        }
        const running = await serve({ dbFile, port, network: net, demo: !!globals.demo });
        const urls = running.urls.map((u) => u + page);
        const lines = [`Shipwake ${versionInfo().label} is running. Open:`, ...urls.map((u) => `  ${u}`)];
        if (net.mode === "local") {
          lines.push(
            net.reason === "no-tailscale"
              ? `Local only: Tailscale is not running (${net.detail}), so Shipwake listens on this machine only. ` +
                  "Install and start Tailscale (https://tailscale.com/download) and restart Shipwake to open it from your other devices."
              : "Local only: Shipwake listens on this machine only.",
          );
        }
        if (created.length) lines.push(`created: ${created.join(", ")}`);
        lines.push("Press Ctrl+C to stop. Shipwake is reachable only while this keeps running.");
        out.emit({ running: true, urls, network: net.mode, created }, lines.join("\n"));
        return untilStopped(running, out.json);
      }),
    );
