import { Command } from "@commander-js/extra-typings";
import { queue, queueCounts, skip } from "../../services/collect.ts";
import { syncRepos } from "../../services/repos.ts";
import { loadConfig } from "../../system/config.ts";
import { intOpt, list, OK, run } from "../run.ts";

export const queueCommand = () =>
  new Command("queue")
    .description("pending sources and how to read them / skip some")
    .option("--limit <n>", "at most this many sources")
    .option("--skip <ids...>", "skip these sources (--skip 1 2 3, --skip 1,2 or --skip 1 --skip 2)")
    .option("--note <text>", "why they were skipped")
    .action((opts, cmd) =>
      run(cmd, ({ out, db }) => {
        syncRepos(db(), loadConfig());
        if (opts.skip?.length) {
          const ids = list(opts.skip).map((s) => intOpt(s, "skip") ?? 0);
          const n = skip(db(), ids, opts.note);
          out.emit({ skipped: n }, `skipped ${n} source(s)`);
          return OK;
        }
        const items = queue(db(), intOpt(opts.limit, "limit"));
        const counts = queueCounts(db());
        const lines = [
          `${counts.pending} pending, ${counts.done} done, ${counts.skipped} skipped` +
            (counts.awaiting_approval
              ? `, ${counts.awaiting_approval} awaiting repo approval (shipwake repos review)`
              : ""),
        ];
        for (const s of items) {
          lines.push(
            `#${String(s.id).padEnd(5)} ${s.repo} ${s.kind} ${s.ref.slice(0, 12)}  ${s.merged_at ?? ""}  ${s.title ?? ""}`,
            ...s.read.map((r) => `       ${r}`),
          );
        }
        out.emit({ counts, pending: items }, lines.join("\n"));
        return OK;
      }),
    );
