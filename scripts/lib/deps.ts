// AGENTS.md asks for a recorded reason for every library: a change to the dependencies of a package.json must come
// with a change to docs/agents/decisions.md. Version bumps (the same package names, as Dependabot makes) are exempt.

export const DECISIONS = "docs/agents/decisions.md";

const SECTIONS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"] as const;

/** `section:name` for every dependency of a package.json, so that moving a package between sections counts too. */
function dependencyKeys(pkg: unknown): Set<string> {
  const keys = new Set<string>();
  if (typeof pkg !== "object" || pkg === null) return keys;
  for (const section of SECTIONS) {
    const deps = (pkg as Record<string, unknown>)[section];
    if (typeof deps === "object" && deps !== null) for (const name of Object.keys(deps)) keys.add(`${section}:${name}`);
  }
  return keys;
}

/** The dependencies added to or removed from a package.json between two versions (undefined: the file is absent). */
export function dependencyChanges(before: unknown, after: unknown): string[] {
  const old = dependencyKeys(before);
  const now = dependencyKeys(after);
  return [
    ...[...now].filter((k) => !old.has(k)).map((k) => `+${k}`),
    ...[...old].filter((k) => !now.has(k)).map((k) => `-${k}`),
  ];
}

export interface PackageChange {
  file: string;
  before: unknown;
  after: unknown;
}

/** A message for every package.json whose dependency names changed while decisions.md did not, or nothing. */
export function unrecordedChanges(packages: PackageChange[], changedFiles: string[]): string[] {
  if (changedFiles.includes(DECISIONS)) return [];
  return packages.flatMap(({ file, before, after }) => {
    const changes = dependencyChanges(before, after);
    return changes.length === 0 ? [] : [`${file}: ${changes.join(", ")}`];
  });
}
