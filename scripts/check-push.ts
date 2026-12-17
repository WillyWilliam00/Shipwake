// lefthook pre-push: refuses pushes to main. Changes reach main through pull requests merged by the owner.
import { readFileSync } from "node:fs";
import { pushesToMain } from "./lib/push.ts";

if (pushesToMain(readFileSync(0, "utf8")).length > 0) {
  console.error("check-push: pushing to main is refused. Push your branch and open a pull request.");
  process.exit(1);
}
