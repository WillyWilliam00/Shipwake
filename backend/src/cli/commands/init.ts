import { Command, Option } from "@commander-js/extra-typings";
import { NETWORK_SETTINGS } from "@shipwake/shared";
import { loadConfig, saveConfig } from "../../system/config.ts";
import { selfInfo } from "../../system/tailscale.ts";
import { collectValues, intOpt, OK, run, UsageError } from "../run.ts";

export const initCommand = () =>
  new Command("init")
    .description("configure without the web setup page")
    .requiredOption("--github-user <login>", "the GitHub account whose work to read")
    .option(
      "--exclude <owner|pattern>",
      "exclude an owner, or repositories matching owner/name (* and ? allowed)",
      collectValues,
    )
    .option("--include <owner/name>", "add a repository search does not find", collectValues)
    .option("--branches <a,b>", "central branches whose direct commits are collected")
    .option("--port <n>", "web server port (8790)")
    .addOption(new Option("--others <access>", "what other tailnet users get").choices(["read", "none"] as const))
    .addOption(new Option("--network <mode>", "auto, local or tailscale").choices(NETWORK_SETTINGS))
    .option("--owner <login>", "the owner's Tailscale login (default: this machine's)")
    .action((opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const cfg = loadConfig();
        cfg.github_user = opts.githubUser;
        for (const x of opts.exclude ?? []) {
          const target = x.includes("/") ? cfg.exclude_repos : cfg.exclude_owners;
          if (!target.includes(x)) target.push(x);
        }
        for (const x of opts.include ?? []) {
          if (!/^[\w.-]+\/[\w.-]+$/.test(x)) throw new UsageError(`--include must be owner/name: ${x}`);
          if (!cfg.include_repos.includes(x)) cfg.include_repos.push(x);
        }
        if (opts.branches)
          cfg.branches = opts.branches
            .split(",")
            .map((b) => b.trim())
            .filter(Boolean);
        const port = intOpt(opts.port, "port");
        if (port) cfg.port = port;
        if (opts.others) cfg.others = opts.others;
        if (opts.network) cfg.network = opts.network;
        if (opts.owner) cfg.owner_login = opts.owner;
        if (!cfg.owner_login) {
          try {
            cfg.owner_login = selfInfo().login;
          } catch {
            // no Tailscale yet: the first start with it fills the login in
          }
        }
        cfg.setup_done = true;
        const path = saveConfig(cfg);
        db(); // creates and migrates the database
        const lines = Object.entries(cfg).map(([k, v]) => `  ${k} = ${JSON.stringify(v)}`);
        out.emit({ config: cfg, path }, `saved ${path}\n${lines.join("\n")}`);
        return OK;
      }),
    );
