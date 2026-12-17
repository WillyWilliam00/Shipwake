import { Command } from "@commander-js/extra-typings";
import { HL_END, HL_START, search } from "../../services/search.ts";
import { sourceLabel } from "../../services/tasks.ts";
import { ATTENTION, intOpt, OK, run } from "../run.ts";

export const searchCommand = () =>
  new Command("search")
    .description("full-text search over tasks and learnings (exit 3 when nothing is found)")
    .argument("<query...>")
    .option("--limit <n>", "at most this many results (20)")
    .action((words, opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const results = search(db(), words.join(" "), { limit: intOpt(opts.limit, "limit") ?? 20 }).map((r) => ({
          ...r,
          snippet: r.snippet.replaceAll(HL_START, "**").replaceAll(HL_END, "**"),
        }));
        const text = results.map((r) => {
          const where = `${r.repo ?? ""}${r.ticket ? " " + r.ticket : ""}, ${(r.date ?? "").slice(0, 10)}`;
          const sources = r.sources.length
            ? `\n    sources: ${r.sources
                .map(
                  (s) =>
                    sourceLabel(s) +
                    (s.tasks.length ? ` (also ${s.tasks.map((x) => x.ticket ?? `task ${x.id}`).join(", ")})` : ""),
                )
                .join(", ")}`
            : "";
          return `[${r.type} ${r.id}] ${r.title}  (${where})\n    ${r.snippet}${sources}\n    shipwake show ${r.type === "learning" ? r.task_id : r.id}`;
        });
        out.emit({ results }, text.join("\n") || "no results");
        return results.length ? OK : ATTENTION;
      }),
    );
