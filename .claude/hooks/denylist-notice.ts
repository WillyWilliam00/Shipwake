// Claude Code SessionStart hook: when the clone has no customer denylist, tells the agent so that it tells the human.
// Agents never create or fill the list (they do not know the clients); guard-paths and guard-bash block it.
import { existsSync } from "node:fs";
import { denylistPath, gitCommonDir, missingDenylistNotice } from "../../scripts/lib/denylist.ts";
import { projectDir, readHookInput, runHook } from "./lib/io.ts";

runHook("denylist-notice", () => {
  const commonDir = gitCommonDir(projectDir(readHookInput()));
  if (commonDir === undefined || existsSync(denylistPath(commonDir))) return;
  const context = `devlog leak scan: ${missingDenylistNotice(denylistPath(commonDir))} Tell the human once; never create, read or fill the denylist yourself.`;
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context } }),
  );
});
