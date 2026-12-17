import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";

/** True when `child` is `parent` itself or inside it. */
export function isInside(child: string, parent: string): boolean {
  const rel = relative(parent, child);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

/** True when `child` is strictly inside `parent` (not `parent` itself). */
export function isStrictlyInside(child: string, parent: string): boolean {
  return child !== parent && isInside(child, parent);
}

/**
 * Expands `~`, `$HOME`, `${HOME}`, `$TMPDIR` and `${TMPDIR}` and resolves the result against `cwd`. Returns undefined
 * when the word still holds a variable or a command substitution: its value is unknown to the guard.
 */
export function resolveWord(word: string, cwd: string, home: string, tmpDir: string): string | undefined {
  const expanded = word
    .replace(/^~(?=\/|$)/, home)
    .replace(/\$\{HOME\}|\$HOME\b/g, home)
    .replace(/\$\{TMPDIR\}|\$TMPDIR\b/g, tmpDir);
  if (expanded.includes("$")) return undefined;
  const path = resolve(cwd, expanded);
  // `dir/*` empties `dir`: treat it as `dir` itself. `dir/foo*` stays a path inside `dir`.
  return /^[*?.]*[*?][*?.]*$/.test(basename(path)) ? dirname(path) : path;
}
