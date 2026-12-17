import { Command } from "@commander-js/extra-typings";
import { entryJsonSchema } from "@shipwake/shared";
import { OK, run } from "../run.ts";

export const schemaCommand = () =>
  new Command("schema").description("print the JSON schema accepted by `shipwake add`").action((_opts, cmd) =>
    run(cmd, () => {
      console.log(JSON.stringify(entryJsonSchema(), null, 2));
      return OK;
    }),
  );
