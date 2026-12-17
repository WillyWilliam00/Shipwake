// Fails when a change adds or removes a dependency in any package.json without changing docs/agents/decisions.md.
//
//   check-deps-recorded.ts                         the commits since the branch left main (pre-push)
//   check-deps-recorded.ts --range <base>..<head>  a pull request (CI)
import { parseArgs } from "node:util";
import { gitOutput, mergeBaseWithMain } from "./lib/git.ts";
import { DECISIONS, unrecordedChanges } from "./lib/deps.ts";

const { values } = parseArgs({ options: { range: { type: "string" } } });

const [from, head = "HEAD"] = values.range?.split("..") ?? [];
const base = from === undefined ? mergeBaseWithMain() : gitOutput(["merge-base", from, head]).trim();
if (base === undefined) {
  console.log("check-deps-recorded: no main branch to compare with, skipped.");
  process.exit(0);
}

const changedFiles = gitOutput(["diff", "--name-only", "--no-renames", base, head]).split("\n").filter(Boolean);

const json = (text: string | undefined): unknown => (text === undefined ? undefined : JSON.parse(text));
const at = (rev: string, file: string): string | undefined => {
  try {
    return gitOutput(["show", `${rev}:${file}`]);
  } catch {
    return undefined;
  }
};

const packages = changedFiles
  .filter((file) => file === "package.json" || file.endsWith("/package.json"))
  .map((file) => ({ file, before: json(at(base, file)), after: json(at(head, file)) }));

const problems = unrecordedChanges(packages, changedFiles);
if (problems.length > 0) {
  console.error(`check-deps-recorded: dependencies changed without a change to ${DECISIONS}:`);
  for (const problem of problems) console.error(`  ${problem}`);
  console.error(
    `Record why each library is added or removed in ${DECISIONS} (AGENTS.md: "Add a dependency only when …").`,
  );
  process.exit(1);
}
