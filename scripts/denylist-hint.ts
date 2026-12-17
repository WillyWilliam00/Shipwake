// After `npm install` (the root postinstall, next to lefthook installing the git hooks): one line when the clone has
// no customer denylist. Never fails the install.
import { existsSync } from "node:fs";
import { denylistPath, gitCommonDir, missingDenylistNotice } from "./lib/denylist.ts";

if (!process.env.CI) {
  const commonDir = gitCommonDir();
  if (commonDir !== undefined && !existsSync(denylistPath(commonDir))) {
    console.log(`Shipwake leak scan: ${missingDenylistNotice(denylistPath(commonDir))}`);
  }
}
