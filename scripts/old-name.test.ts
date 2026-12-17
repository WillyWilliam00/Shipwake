// The project's name before Shipwake must not come back (docs/agents/decisions.md, "Renamed from … to Shipwake").
// Only the changelog's history and the decision that records the rename may still say it.
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const OLD = ["dev", "log"].join("");
const ALLOWED = new Set(["CHANGELOG.md", "docs/agents/decisions.md"]);
const git = (args: string[]) =>
  execFileSync("git", args, { cwd: import.meta.dirname, encoding: "utf8" })
    .split("\n")
    .filter(Boolean);

describe("the old name", () => {
  it("is in no tracked file but the changelog and the rename decision", () => {
    // git grep exits 1 when nothing matches.
    let files: string[] = [];
    try {
      files = git(["grep", "-I", "-i", "-l", "--full-name", OLD, "--", ":/"]);
    } catch (e) {
      if ((e as { status?: number }).status !== 1) throw e;
    }
    expect(files.filter((f) => !ALLOWED.has(f))).toEqual([]);
  });

  it("is in no tracked file name", () => {
    const names = git(["ls-files", "--full-name", ":/"]).filter((f) => f.toLowerCase().includes(OLD));
    expect(names).toEqual([]);
  });
});
