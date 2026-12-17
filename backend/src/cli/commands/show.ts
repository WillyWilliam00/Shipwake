import { Command } from "@commander-js/extra-typings";
import { taskDetail } from "../../services/tasks.ts";
import { intOpt, OK, run, UsageError } from "../run.ts";

export const showCommand = () =>
  new Command("show")
    .description("one task with its learnings and sources (and the other tasks of each source)")
    .argument("<task_id>")
    .action((idArg, _opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const id = intOpt(idArg, "id");
        if (!id) throw new UsageError("show needs a task id");
        const t = taskDetail(db(), id);
        const lines = [`Task ${t.id}: ${t.title}  [${t.repo}${t.ticket ? " " + t.ticket : ""}]`, "", t.summary];
        if (t.problem) lines.push("", `Problem: ${t.problem}`);
        if (t.solution) lines.push("", `Solution: ${t.solution}`);
        lines.push("", `Technologies: ${t.technologies.map((x) => x.name).join(", ")}`);
        if (t.keywords.length) lines.push(`Keywords: ${t.keywords.join(", ")}`);
        for (const l of t.learnings) lines.push("", `Learning ${l.id}: ${l.title}`, `  ${l.body}`);
        lines.push(
          "",
          ...t.sources.map(
            (s) =>
              `${s.kind} ${s.ref.slice(0, 12)} ${s.url ?? ""}` +
              (s.tasks.length
                ? `\n    also in: ${s.tasks.map((x) => `task ${x.id}${x.ticket ? ` (${x.ticket})` : ""}`).join(", ")}`
                : ""),
          ),
        );
        out.emit(t, lines.join("\n"));
        return OK;
      }),
    );
