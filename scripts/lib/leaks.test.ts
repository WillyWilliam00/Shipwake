import { describe, expect, it } from "vitest";
import { compileDenylist, findLeaks, parseAddedLines, redact } from "./leaks.ts";

// Secret-shaped test values are built at run time so that this file does not trip the scanner itself.
const fake = (prefix: string, length: number, alphabet = "aB3") =>
  prefix + Array.from({ length }, (_, i) => alphabet[i % alphabet.length]).join("");

describe("secrets", () => {
  it.each([
    ["GitHub token", fake("ghp_", 36)],
    ["GitHub token", fake("gho_", 36)],
    ["GitHub token", fake("ghu_", 40)],
    ["GitHub token", fake("ghs_", 36)],
    ["GitHub token", fake("ghr_", 36)],
    ["GitHub fine-grained token", fake("github_pat_", 82)],
    ["Tailscale key", fake("tskey-auth-", 30)],
    ["private key", `-----BEGIN ${"OPENSSH"} PRIVATE KEY-----`],
    ["private key", `-----BEGIN ${"PRIVATE"} KEY-----`],
    ["AWS access key", fake("AKIA", 16, "A1Z")],
    ["Slack token", fake("xoxb-", 20)],
    ["OpenAI or Anthropic key", fake("sk-ant-", 40)],
    ["Google API key", fake("AIza", 35)],
    ["Stripe live key", fake("sk_live_", 24)],
    ["npm token", fake("npm_", 36)],
  ])("finds a %s", (kind, secret) => {
    const findings = findLeaks(`const token = "${secret}";`, []);
    expect(findings.map((f) => f.kind)).toContain(kind);
    expect(findings.find((f) => f.kind === kind)?.redacted).not.toContain(secret.slice(6));
  });

  it.each([
    "the gh CLI prints tokens that start with ghp_ or github_pat_",
    'GH_TOKEN="$(gh auth token --user someone)" gh pr view',
    "tskey- prefixes are blocked",
    "-----BEGIN PUBLIC KEY-----",
    "sk-short",
    "const ask = 'task-123'",
  ])("ignores %s", (text) => {
    expect(findLeaks(text, [])).toEqual([]);
  });

  it("redacts to a prefix and a length", () => {
    const secret = fake("ghp_", 36);
    expect(redact(secret)).toBe("ghp_… (40 chars)");
  });
});

describe("denylist", () => {
  const denylist = compileDenylist(
    ["# invented clients for the tests", "", "acme-secret-client", "  Globex  ", "ACME-\\d+", "(unbalanced"].join("\n"),
  );

  it("ignores blank lines and comments", () => {
    expect(denylist).toHaveLength(4);
  });

  it.each([
    "fix the Acme-Secret-Client checkout",
    "globex rollout",
    "Closes ACME-1234",
    "acme-77 follow-up",
    "an (unbalanced term",
  ])("finds %s, case-insensitively", (text) => {
    expect(findLeaks(text, denylist)).toEqual([{ kind: "denylisted term" }]);
  });

  it.each(["fix the cart total", "ACME-ticket", "unbalanced"])("ignores %s", (text) => {
    expect(findLeaks(text, denylist)).toEqual([]);
  });

  it("never reports the matched text", () => {
    expect(JSON.stringify(findLeaks("globex", denylist))).not.toMatch(/globex/i);
  });
});

describe("parseAddedLines", () => {
  it("returns the added lines with file and line number", () => {
    const diff = [
      "diff --git a/a.ts b/a.ts",
      "--- a/a.ts",
      "+++ b/a.ts",
      "@@ -1,0 +2,2 @@",
      "+first",
      "+second",
      "@@ -10 +12 @@",
      "-old",
      "+new",
      "diff --git a/gone.ts b/gone.ts",
      "--- a/gone.ts",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-removed",
    ].join("\n");
    expect(parseAddedLines(diff)).toEqual([
      { file: "a.ts", line: 2, text: "first" },
      { file: "a.ts", line: 3, text: "second" },
      { file: "a.ts", line: 12, text: "new" },
    ]);
  });
});
