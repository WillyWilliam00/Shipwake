import { Command } from "@commander-js/extra-typings";
import { editTask, splitCandidates, splitTask } from "../../services/edit.ts";
import { collectValues, intOpt, list, OK, run, UsageError } from "../run.ts";
import { editText, requireChange } from "./edit-text.ts";

const edit = () =>
  new Command("edit")
    .description("change a task's text, keywords and technologies")
    .argument("<id>")
    .option("--title <text>")
    .option("--summary <text>")
    .option("--problem <text>")
    .option("--solution <text>")
    .option("--add-keyword <k>", "repeatable; also a comma-separated list", collectValues)
    .option("--keywords <k>", "same as --add-keyword", collectValues)
    .option("--remove-keyword <k>", "repeatable", collectValues)
    .option("--add-tech <name>", "repeatable", collectValues)
    .option("--tech <name>", "same as --add-tech", collectValues)
    .option("--remove-tech <name>", "repeatable", collectValues)
    .option("--body <text>", "(learnings only)")
    .action((idArg, o, cmd) =>
      run(cmd, ({ out, db }) => {
        const id = intOpt(idArg, "id");
        if (!id) throw new UsageError("task edit needs a task id");
        if (o.body !== undefined) throw new UsageError("tasks have no --body; use --summary, --problem or --solution");
        const add = list(o.addKeyword, o.keywords);
        const remove = list(o.removeKeyword);
        const addTech = list(o.addTech, o.tech);
        const removeTech = list(o.removeTech);
        requireChange([o.title, o.summary, o.problem, o.solution, add, remove, addTech, removeTech]);
        const r = editTask(db(), id, {
          title: o.title,
          summary: o.summary,
          problem: o.problem,
          solution: o.solution,
          keywords: { add, remove },
          technologies: { add: addTech, remove: removeTech },
        });
        out.emit(r, editText("task", r));
        return OK;
      }),
    );

const split = () =>
  new Command("split")
    .description("one task per ticket for a task recorded with several (no ID: list them)")
    .argument("[id]")
    .action((idArg, _opts, cmd) =>
      run(cmd, ({ out, db }) => {
        if (!idArg) {
          const candidates = splitCandidates(db());
          const text = candidates
            .map(
              (c) =>
                `task ${c.id} [${c.repo} ${c.ticket}] ${c.title}\n    shipwake task split ${c.id}   -> ${c.keys.join(", ")}`,
            )
            .join("\n");
          out.emit({ candidates }, text || "no task holds several tickets");
          return OK;
        }
        const r = splitTask(db(), intOpt(idArg, "id") ?? 0);
        const into = r.tasks
          .map((x) => `task ${x.id} ${x.ticket}${x.action === "merged" ? " (existing)" : ""}`)
          .join(", ");
        out.emit(
          r,
          `split task ${r.from.id} (${r.from.ticket}) into ${into}\n` +
            "Each new task starts as a copy: refine it with shipwake task edit, and drop learnings that belong elsewhere with shipwake learning delete.",
        );
        return OK;
      }),
    );

export const taskCommand = () =>
  new Command("task")
    .alias("tasks")
    .description("correct or split recorded tasks")
    .addCommand(edit())
    .addCommand(split());
