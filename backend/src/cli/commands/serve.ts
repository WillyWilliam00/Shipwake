import { Command } from "@commander-js/extra-typings";
import { serve, type Running } from "../../server/serve.ts";
import { loadConfig } from "../../system/config.ts";
import { resolveNetwork } from "../../system/network.ts";
import { VERSION } from "../../system/paths.ts";
import { TailscaleError } from "../../system/tailscale.ts";
import { ERROR, intOpt, OK, run } from "../run.ts";

/** Keep serving until Ctrl+C (SIGINT) or SIGTERM, then close connections and the database. */
export function untilStopped(running: Running, quiet: boolean): Promise<number> {
  return new Promise((done) => {
    let stopping = false;
    const onSignal = () => {
      if (stopping) process.exit(ERROR); // second Ctrl+C: do not wait
      stopping = true;
      if (!quiet) console.error("\nstopping Shipwake…");
      running.stop().then(
        () => done(OK),
        () => done(ERROR),
      );
    };
    process.on("SIGINT", onSignal);
    process.on("SIGTERM", onSignal);
  });
}

export const serveCommand = () =>
  new Command("serve")
    .description("run the web server in the foreground (Ctrl+C stops it); no config or setup is created")
    .option("--port <n>", "port (the config's, 8790 by default)")
    .option("--local", "listen on this machine only, even with Tailscale running")
    .action((opts, cmd) =>
      run(cmd, async ({ out, dbFile, globals }) => {
        const cfg = loadConfig();
        const port = intOpt(opts.port, "port") ?? cfg.port;
        let running: Running;
        try {
          const network = resolveNetwork(cfg.network, { local: !!opts.local });
          running = await serve({ dbFile, port, network, demo: !!globals.demo });
        } catch (e) {
          if (e instanceof TailscaleError) {
            return out.error(
              `${e.message}. The config says network = "tailscale"; run \`sudo tailscale up\`, or use --local.`,
            );
          }
          return out.error(`cannot listen on port ${port}: ${(e as Error).message}`);
        }
        const local = running.network.mode === "local" ? " (local only)" : "";
        out.emit(
          { urls: running.urls, network: running.network.mode },
          `Shipwake ${VERSION} listening on ${running.urls.join(", ")}${local} (Ctrl+C stops it)`,
        );
        return untilStopped(running, out.json);
      }),
    );
