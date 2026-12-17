import { Command, Option } from "@commander-js/extra-typings";
import type { TechSummary } from "@shipwake/shared";
import { techOrigins } from "../../services/tech-pages.ts";
import {
  deleteTech,
  ignoreTech,
  KINDS,
  listIgnored,
  listTechs,
  markReviewed,
  merge,
  requireTech,
  unignoreTech,
} from "../../services/techs.ts";
import { OK, run } from "../run.ts";

const row = (t: TechSummary) =>
  `${t.name.padEnd(30)} ${t.kind.padEnd(10)} ${String(t.tasks).padStart(3)} tasks ${String(t.learnings).padStart(3)} learnings` +
  `${t.is_new ? "  NEW" : ""}${t.aliases.length ? `  aka ${t.aliases.join(", ")}` : ""}`;

const list = () =>
  new Command("list")
    .description("technologies, most used first")
    .option("--ignored", 'names marked "not a technology"')
    .action((opts, cmd) =>
      run(cmd, ({ out, db }) => {
        if (opts.ignored) {
          const ignored = listIgnored(db());
          const text = ignored
            .map(
              (x) =>
                `${x.name}${x.aliases.length ? `  (also ${x.aliases.join(", ")})` : ""}  ignored ${x.ignored_at.slice(0, 10)}`,
            )
            .join("\n");
          out.emit({ ignored }, text || "no ignored names");
          return OK;
        }
        const items = listTechs(db());
        out.emit({ technologies: items }, items.map(row).join("\n"));
        return OK;
      }),
    );

const review = () =>
  new Command("review")
    .description("new technologies to keep or merge, and unused ones; with NAME: keep it")
    .argument("[name...]")
    .addOption(new Option("--kind <kind>", "change its kind while keeping it").choices(KINDS))
    .action((names, opts, cmd) =>
      run(cmd, ({ out, db }) => {
        if (names.length) {
          const r = markReviewed(db(), names.join(" "), opts.kind);
          out.emit(r, `kept ${r.reviewed}`);
          return OK;
        }
        const items = listTechs(db(), { onlyNew: true });
        // technologies left without any task or learning (after edits): listed, never deleted automatically
        const unused = listTechs(db()).filter((t) => !t.tasks && !t.learnings);
        const lines = items.map(row);
        if (items.length)
          lines.push("\nKeep: shipwake tech review NAME [--kind K]   Duplicate: shipwake tech merge FROM INTO");
        if (unused.length)
          lines.push("", "Unused (no task, no learning):", ...unused.map(row), "\nDelete: shipwake tech delete NAME");
        out.emit(
          { technologies: items, unused },
          items.length || unused.length ? lines.join("\n") : "nothing to review",
        );
        return OK;
      }),
    );

const show = () =>
  new Command("show")
    .description("where a technology comes from: its tasks and learnings, with their PRs and commits")
    .argument("<name...>")
    .action((names, _opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const r = techOrigins(db(), requireTech(db(), names.join(" ")).id);
        const date = (d: string | null) => (d ?? "").slice(0, 10);
        const sources = (items: { label: string; url: string }[]) =>
          items.map((s) => `\n      ${s.label}  ${s.url}`).join("");
        const lines = [`${r.name}  (${r.kind}${r.is_new ? ", new" : ""})`];
        lines.push(
          "",
          `Tasks (${r.tasks.length}):`,
          ...r.tasks.map(
            (t) =>
              `  [task ${t.id}] ${t.title}  (${t.repo}${t.ticket ? " " + t.ticket : ""}, ${date(t.date)})${sources(t.sources)}`,
          ),
        );
        lines.push(
          "",
          `Learnings (${r.learnings.length}):`,
          ...r.learnings.map(
            (l) =>
              `  [learning ${l.id}] ${l.title}${l.task_id ? `  (task ${l.task_id}${l.ticket ? " " + l.ticket : ""})` : ""}${sources(l.sources)}`,
          ),
        );
        if (!r.tasks.length && !r.learnings.length) lines.push("", "Unused: no task or learning is tagged with it.");
        out.emit(r, lines.join("\n"));
        return OK;
      }),
    );

const mergeCmd = () =>
  new Command("merge")
    .description("merge a duplicate into another technology; its names become aliases")
    .argument("<from>")
    .argument("<into>")
    .action((from, into, _opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const r = merge(db(), from, into);
        out.emit(
          r,
          `merged ${r.merged} into ${r.into} (${r.tasks} tasks, ${r.learnings} learnings); "${r.merged}" is now an alias`,
        );
        return OK;
      }),
    );

const remove = () =>
  new Command("delete")
    .description("delete a technology nothing uses any more")
    .argument("<name...>")
    .action((names, _opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const r = deleteTech(db(), names.join(" "));
        out.emit(r, `deleted ${r.deleted}`);
        return OK;
      }),
    );

const ignore = () =>
  new Command("ignore")
    .description(
      '"not a technology": unlink it everywhere, delete it, and drop the name from every later `shipwake add`',
    )
    .argument("<name...>")
    .action((names, _opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const r = ignoreTech(db(), names.join(" "));
        out.emit(
          r,
          `${r.ignored} is not a technology: removed from ${r.tasks} task(s) and ${r.learnings} learning(s); ` +
            `shipwake add drops ${r.names.join(", ")} from now on (undo: shipwake tech unignore ${JSON.stringify(r.ignored)})`,
        );
        return OK;
      }),
    );

const unignore = () =>
  new Command("unignore")
    .description("undo `tech ignore` (the links removed then are not restored)")
    .argument("<name...>")
    .action((names, _opts, cmd) =>
      run(cmd, ({ out, db }) => {
        const r = unignoreTech(db(), names.join(" "));
        out.emit(r, `${r.names.join(", ")} can be technologies again (the links removed before are not restored)`);
        return OK;
      }),
    );

export const techCommand = () =>
  new Command("tech")
    .description("technologies: list, show, review, merge, delete, ignore, unignore")
    .addCommand(list(), { isDefault: true })
    .addCommand(show())
    .addCommand(review())
    .addCommand(mergeCmd())
    .addCommand(remove())
    .addCommand(ignore())
    .addCommand(unignore());
