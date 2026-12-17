import { Command } from "@commander-js/extra-typings";
import { deleteLearning, editLearning } from "../../services/edit.ts";
import { collectValues, intOpt, list, OK, run, UsageError } from "../run.ts";
import { editText, requireChange } from "./edit-text.ts";

const id = (value: string) => {
  const n = intOpt(value, "id");
  if (!n) throw new UsageError("a learning id is needed");
  return n;
};

const edit = () =>
  new Command("edit")
    .description("change a learning; this is how a wrong title is fixed (`shipwake add` matches learnings by title)")
    .argument("<id>")
    .option("--title <text>")
    .option("--body <text>")
    .option("--keywords <k>", "replace every keyword (repeatable; also a comma-separated list)", collectValues)
    .option("--add-keyword <k>", "repeatable", collectValues)
    .option("--remove-keyword <k>", "repeatable", collectValues)
    .option("--tech <name>", "add a technology (repeatable)", collectValues)
    .option("--add-tech <name>", "same as --tech", collectValues)
    .option("--remove-tech <name>", "repeatable", collectValues)
    .option("--summary <text>", "(tasks only)")
    .option("--problem <text>", "(tasks only)")
    .option("--solution <text>", "(tasks only)")
    .action((idArg, o, cmd) =>
      run(cmd, ({ out, db }) => {
        for (const [key, value] of Object.entries({ summary: o.summary, problem: o.problem, solution: o.solution })) {
          if (value !== undefined) throw new UsageError(`learnings have no --${key}; use --title or --body`);
        }
        const set = o.keywords ? list(o.keywords) : undefined;
        const add = list(o.addKeyword);
        const remove = list(o.removeKeyword);
        const addTech = list(o.addTech, o.tech);
        const removeTech = list(o.removeTech);
        requireChange([o.title, o.body, set, add, remove, addTech, removeTech]);
        const r = editLearning(db(), id(idArg), {
          title: o.title,
          body: o.body,
          keywords: { set, add, remove },
          technologies: { add: addTech, remove: removeTech },
        });
        out.emit(r, editText("learning", r));
        return OK;
      }),
    );

const remove = () =>
  new Command("delete")
    .description("delete a learning")
    .argument("<id>")
    .action((idArg, _opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const r = deleteLearning(db(), id(idArg));
        out.emit(r, `deleted learning ${r.deleted} (${r.title})`);
        return OK;
      }),
    );

export const learningCommand = () =>
  new Command("learning")
    .alias("learnings")
    .description("correct or delete learnings")
    .addCommand(edit())
    .addCommand(remove());
