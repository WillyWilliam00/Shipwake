import { Command } from "@commander-js/extra-typings";
import { parseSince } from "../../services/collect.ts";
import { approveRepo, excludeRepo, listRepos, syncRepos } from "../../services/repos.ts";
import { discover } from "../../github/discover.ts";
import { makeGh } from "../../github/gh.ts";
import { loadConfig, saveConfig } from "../../system/config.ts";
import { intOpt, OK, run, UsageError } from "../run.ts";

const review = () =>
  new Command("review")
    .description("repositories awaiting approval")
    .option("--all", "every known repository and its state")
    .action((opts, cmd) =>
      run(cmd, ({ out, db }) => {
        syncRepos(db(), loadConfig());
        const repos = listRepos(db(), opts.all ? undefined : "pending-approval");
        const text = repos
          .map(
            (r) =>
              `${r.state.padEnd(16)} ${r.name.padEnd(48)} ${String(r.prs).padStart(4)} PRs ${String(r.commits).padStart(4)} commits queued`,
          )
          .join("\n");
        const keep = repos.some((r) => r.state === "pending-approval")
          ? "\n\nKeep: shipwake repos approve OWNER/NAME   Leave out: shipwake repos exclude OWNER/NAME"
          : "";
        out.emit({ repos }, (text || "no repository awaiting approval") + keep);
        return OK;
      }),
    );

const decide = (action: "approve" | "exclude") =>
  new Command(action)
    .description(
      action === "approve"
        ? "keep a new repository: its queued sources go to the agent"
        : "exclude a repository (config exclusion; its queue is skipped)",
    )
    .argument("<owner/name>")
    .action((name, _opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const cfg = loadConfig();
        syncRepos(db(), cfg);
        if (action === "approve") {
          const { config, ...r } = approveRepo(db(), cfg, name);
          if (r.config_changed) saveConfig(config);
          out.emit(
            r,
            `approved ${r.repo}: ${r.queued} queued source(s) now go to the agent${r.config_changed ? " (added to include_repos)" : ""}`,
          );
        } else {
          const { config, ...r } = excludeRepo(db(), cfg, name);
          if (r.config_changed) saveConfig(config);
          out.emit(
            r,
            `excluded ${r.repo}: ${r.skipped} queued source(s) skipped${r.config_changed ? ", added to exclude_repos" : ""}`,
          );
        }
        return OK;
      }),
    );

export const reposCommand = () =>
  new Command("repos")
    .description("repositories found on GitHub, with counts")
    .option("--months <n>", "look back this many months (12)")
    .option("--all", "also the excluded ones")
    .option("--github-user <login>", "whose repositories (default: the configured user)")
    .action((opts, cmd) =>
      run(cmd, ({ out }) => {
        const cfg = loadConfig();
        if (opts.githubUser) cfg.github_user = opts.githubUser;
        if (!cfg.github_user) throw new UsageError("no GitHub user: pass --github-user or run the setup");
        const since = parseSince(`${intOpt(opts.months, "months") ?? 12}m`);
        const repos = discover(makeGh(cfg.github_user), cfg, since).filter((r) => opts.all || !r.excluded);
        const text = repos
          .map(
            (r) =>
              `${r.excluded ? "x" : " "} ${r.name.padEnd(48)} ${String(r.prs).padStart(4)} PRs ${String(r.commits).padStart(4)} commits${r.manual ? "  (added)" : ""}`,
          )
          .join("\n");
        out.emit({ repos }, text || "no repositories found");
        return OK;
      }),
    )
    .addCommand(review())
    .addCommand(decide("approve"))
    .addCommand(decide("exclude"));
