// Agent hook at session start: when the clone has no customer denylist, tells the agent so that it tells the human.
// Agents never create or fill the list (they do not know the clients); guard-paths and guard-bash block it.
import { existsSync } from "node:fs";
import { denylistPath, gitCommonDir, missingDenylistNotice } from "../lib/denylist.ts";
import { runAgentHook } from "./lib/io.ts";

runAgentHook("denylist-notice", ({ cwd }) => {
  const commonDir = gitCommonDir(cwd);
  if (commonDir === undefined || existsSync(denylistPath(commonDir))) return { kind: "allow" };
  return {
    kind: "context",
    text: `Shipwake leak scan: ${missingDenylistNotice(denylistPath(commonDir))} Tell the human once; never create, read or fill the denylist yourself.`,
  };
});
