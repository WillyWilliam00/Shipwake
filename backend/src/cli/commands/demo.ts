import { Command } from "@commander-js/extra-typings";
import { buildDemo } from "../../services/demo.ts";
import { demoDbPath } from "../../system/config.ts";
import { OK, run } from "../run.ts";

export const demoCommand = () =>
  new Command("demo").description("build a separate database with invented data").action((_opts, cmd) =>
    run(cmd, ({ out, globals }) => {
      const r = buildDemo(globals.db ?? demoDbPath());
      out.emit(
        r,
        `demo database with ${r.tasks} invented tasks: ${r.db}\ntry: shipwake --demo search webhook   or   shipwake serve --demo`,
      );
      return OK;
    }),
  );
