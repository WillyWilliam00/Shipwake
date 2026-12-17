import { readFileSync } from "node:fs";
import { Command } from "@commander-js/extra-typings";
import type { AddResult } from "@shipwake/shared";
import { add } from "../../services/entries.ts";
import { ShipwakeError } from "../../services/errors.ts";
import { OK, run, USAGE } from "../run.ts";

const line = (r: AddResult) =>
  `${r.action} task ${r.task_id} (${r.key}), ${r.learnings.length} learning(s)` +
  (r.new_technologies.length ? `; new technologies to review: ${r.new_technologies.join(", ")}` : "") +
  (r.ignored_technologies.length
    ? `; dropped ${r.ignored_technologies.join(", ")} (the owner marked them as not technologies: do not add them under another name)`
    : "");

export const addCommand = () =>
  new Command("add")
    .description("record entries (JSON, see `shipwake schema`); one transaction per entry")
    .argument("<file>", "a JSON file with one entry or a list of entries, or - for stdin")
    .action((file, _opts, cmd) =>
      run(cmd, ({ out, db }) => {
        let data: unknown;
        try {
          data = JSON.parse(readFileSync(file === "-" ? 0 : file, "utf8"));
        } catch (e) {
          return out.error(`cannot read JSON: ${(e as Error).message}`, USAGE);
        }
        const results: AddResult[] = [];
        for (const [i, entry] of (Array.isArray(data) ? data : [data]).entries()) {
          try {
            results.push(add(db(), entry));
          } catch (e) {
            if (!(e instanceof ShipwakeError) || e.code !== "invalid") throw e;
            if (e.details) {
              return out.json
                ? out.error(`entry ${i} is invalid`, USAGE, { errors: e.details, added: results })
                : out.error(
                    `entry ${i} is invalid (nothing written for it):\n  ${e.details.join("\n  ")}\nSchema: shipwake schema`,
                    USAGE,
                  );
            }
            return out.error(`entry ${i}: ${e.message}`, USAGE, { added: results });
          }
        }
        out.emit({ results }, results.map(line).join("\n"));
        return OK;
      }),
    );
