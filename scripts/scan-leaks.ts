// Scans what is about to become public for secrets and for customer terms from the developer's own denylist.
//
//   scan-leaks.ts --staged                  the staged diff (lefthook pre-commit)
//   scan-leaks.ts --message-file <file>     a commit message (lefthook commit-msg)
//   scan-leaks.ts --range <base>..<head>    the lines a range adds and the messages of its commits (CI)
//   scan-leaks.ts --env-text <NAME>         the text in an environment variable, e.g. a PR title or body (CI)
//   --secrets-only                          skip the denylist (CI: the denylist never leaves the developer's machine)
//
// The denylist is the clone's own file in its common git folder (scripts/lib/denylist.ts; format and example:
// examples/denylist.example.txt). Without it only secrets are scanned, with a notice at most once a day per clone.
// Findings name the place and the kind of rule, never the denylist or the denylisted text. Exit code 1 when something
// is found.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { denylistPath, gitCommonDir, missingDenylistNotice } from "./lib/denylist.ts";
import { gitOutput } from "./lib/git.ts";
import { compileDenylist, findLeaks, parseAddedLines } from "./lib/leaks.ts";

const { values } = parseArgs({
  options: {
    staged: { type: "boolean", default: false },
    "message-file": { type: "string" },
    range: { type: "string" },
    "env-text": { type: "string", multiple: true, default: [] },
    "secrets-only": { type: "boolean", default: false },
  },
});

function loadDenylist(): RegExp[] {
  if (values["secrets-only"]) {
    const notice = process.env.GITHUB_ACTIONS ? "::notice::" : "";
    console.log(`${notice}scan-leaks: secrets only; customer terms are checked by each developer's pre-commit hook.`);
    return [];
  }
  const commonDir = gitCommonDir();
  if (commonDir === undefined) return [];
  const file = denylistPath(commonDir);
  if (!existsSync(file)) {
    // At most once a day per clone, so that the notice is not noise.
    const stamp = join(commonDir, "shipwake-denylist-notice");
    const today = new Date().toISOString().slice(0, 10);
    if (!existsSync(stamp) || readFileSync(stamp, "utf8") !== today) {
      console.log(`scan-leaks: ${missingDenylistNotice(file)}`);
      writeFileSync(stamp, today);
    }
    return [];
  }
  return compileDenylist(readFileSync(file, "utf8"));
}

const denylist = loadDenylist();
const problems: string[] = [];

function scan(where: string, text: string) {
  for (const finding of findLeaks(text, denylist)) {
    problems.push(`${where}: ${finding.kind}${finding.redacted ? ` (${finding.redacted})` : ""}`);
  }
}

function scanDiff(args: string[]) {
  const diff = gitOutput(["diff", "-U0", "--no-color", "--no-ext-diff", "--no-renames", ...args]);
  for (const { file, line, text } of parseAddedLines(diff)) scan(`${file}:${line}`, text);
}

function scanMessage(where: string, message: string) {
  message.split("\n").forEach((line, i) => scan(`${where}, line ${i + 1}`, line));
}

if (values.staged) scanDiff(["--cached"]);
if (values["message-file"] !== undefined) {
  const message = readFileSync(values["message-file"], "utf8")
    .split("\n")
    .map((line) => (line.startsWith("#") ? "" : line))
    .join("\n");
  scanMessage("commit message", message);
}
if (values.range !== undefined) {
  const [base, head] = values.range.split("..");
  scanDiff([`${base}...${head}`]);
  const log = gitOutput(["log", "--format=%H%x00%B%x01", `${base}..${head}`]);
  for (const entry of log.split("\x01")) {
    const [sha, message] = entry.trim().split("\0");
    if (sha && message !== undefined) scanMessage(`commit ${sha.slice(0, 7)} message`, message);
  }
}
for (const name of values["env-text"]) scanMessage(name, process.env[name] ?? "");

if (problems.length > 0) {
  console.error("scan-leaks: found what looks like a secret or a customer term:");
  for (const problem of problems) console.error(`  ${problem}`);
  console.error(
    "Remove it (and rotate a real secret). For a false positive in a secret pattern, change scripts/lib/leaks.ts; for the denylist, change your own list.",
  );
  process.exit(1);
}
