import { Command } from "@commander-js/extra-typings";
import { collect, defaultSince, parseSince } from "../../services/collect.ts";
import { makeGh } from "../../github/gh.ts";
import { loadConfig } from "../../system/config.ts";
import { ATTENTION, OK, run } from "../run.ts";

export const collectCommand = () =>
  new Command("collect")
    .description(
      "queue new merged PRs and central-branch commits (default: since the last collect); sources of a repository seen for the first time wait for your approval",
    )
    .option("--since <period>", "1d, 2w, 6m, 1y or a date")
    .action((opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const cfg = loadConfig();
        const since = opts.since ? parseSince(opts.since) : defaultSince(db());
        // progress always goes to stderr (the web UI reads it)
        const result = collect(makeGh(cfg.github_user), db(), cfg, since, (repo, a) =>
          console.error(
            `  ${repo}: +${a.prs} PRs, +${a.commits} commits${a.skipped ? `, ${a.skipped} queued commits skipped` : ""}${a.awaiting_approval ? " (new repository, awaiting approval)" : ""}`,
          ),
        );
        const text = [
          `collected since ${since.toISOString().slice(0, 10)} from ${result.repos} repos: ${result.prs} new PRs, ${result.commits} new commits${result.skipped ? `, ${result.skipped} queued commits skipped (not direct)` : ""}; ${result.pending} pending in the queue`,
          ...result.awaiting_approval.map(
            (r) =>
              `  awaiting approval: ${r.name} (${r.prs} PRs, ${r.commits} commits): shipwake repos approve|exclude ${r.name}`,
          ),
          ...result.errors.map((e) => `  error in ${e.repo}: ${e.error}`),
        ].join("\n");
        out.emit(result, text);
        return result.errors.length ? ATTENTION : OK;
      }),
    );
