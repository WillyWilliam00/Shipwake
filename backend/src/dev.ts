// `npm run shipwake -- <command>`: the new CLI from the sources, with the development config and database (dev-env.ts),
// run from the directory npm was started in.
import "./dev-env.ts";
import { runMain } from "./cli/main.ts";

if (process.env.INIT_CWD) process.chdir(process.env.INIT_CWD);
await runMain();
