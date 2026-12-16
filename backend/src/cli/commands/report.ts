import { Command } from "@commander-js/extra-typings";
import { parseSince } from "../../services/collect.ts";
import { report, toMarkdown } from "../../services/report.ts";
import { OK, run } from "../run.ts";

export const reportCommand = () =>
  new Command("report")
    .description("Markdown summary of what was recorded")
    .option("--since <period>", "1d, 2w, 6m, 1y or a date", "1d")
    .action((opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const data = report(db(), parseSince(opts.since));
        out.emit(data, toMarkdown(data));
        return OK;
      }),
    );
