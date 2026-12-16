import { existsSync } from "node:fs";
import { delimiter, join } from "node:path";

/** Full path of `cmd` on PATH, or null. */
export function which(cmd: string, path = process.env.PATH ?? ""): string | null {
  for (const dir of path.split(delimiter)) {
    const p = join(dir, cmd);
    if (dir && existsSync(p)) return p;
  }
  return null;
}
