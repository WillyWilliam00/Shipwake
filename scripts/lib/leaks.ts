// What scan-leaks looks for, as pure functions: high-confidence secret shapes and the developer's own denylist of
// customer terms. The denylist is never in the repository (a public repository would publish it) and never printed.

export interface Finding {
  /** "GitHub token", "private key", …, or "denylisted term". */
  kind: string;
  /** For secrets only: the start of the match and its length, never the whole secret. Nothing for denylist terms. */
  redacted?: string;
}

export interface AddedLine {
  file: string;
  line: number;
  text: string;
}

const SECRETS: { kind: string; pattern: RegExp }[] = [
  { kind: "GitHub token", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/ },
  { kind: "GitHub fine-grained token", pattern: /\bgithub_pat_[A-Za-z0-9_]{50,}\b/ },
  { kind: "Tailscale key", pattern: /\btskey-[A-Za-z0-9-]{20,}/ },
  { kind: "private key", pattern: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----/ },
  { kind: "AWS access key", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { kind: "Slack token", pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/ },
  { kind: "OpenAI or Anthropic key", pattern: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{32,}/ },
  { kind: "Google API key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { kind: "Stripe live key", pattern: /\b[sr]k_live_[0-9A-Za-z]{20,}/ },
  { kind: "npm token", pattern: /\bnpm_[A-Za-z0-9]{36}\b/ },
];

/** The first characters of a secret and its length: enough to find it, not enough to use it. */
export function redact(secret: string): string {
  return `${secret.slice(0, Math.min(4, Math.floor(secret.length / 4)))}… (${secret.length} chars)`;
}

/**
 * The denylist file's rules: one case-insensitive term or regular expression per line; blank lines and lines starting
 * with # are ignored. A line that is not a valid regular expression is matched as plain text.
 */
export function compileDenylist(text: string): RegExp[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      try {
        return new RegExp(line, "i");
      } catch {
        return new RegExp(line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      }
    });
}

export function findLeaks(text: string, denylist: RegExp[]): Finding[] {
  const findings: Finding[] = [];
  for (const { kind, pattern } of SECRETS) {
    const match = pattern.exec(text);
    if (match) findings.push({ kind, redacted: redact(match[0]) });
  }
  if (denylist.some((term) => term.test(text))) findings.push({ kind: "denylisted term" });
  return findings;
}

/** The lines a unified diff (`git diff -U0`) adds, with their file and line number in the new version. */
export function parseAddedLines(diff: string): AddedLine[] {
  const added: AddedLine[] = [];
  let file: string | undefined;
  let line = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++ ")) {
      const path = raw.slice(4);
      file = path === "/dev/null" ? undefined : path.replace(/^"?b\//, "").replace(/"$/, "");
    } else if (raw.startsWith("@@")) {
      line = Number(/\+(\d+)/.exec(raw)?.[1] ?? 0);
    } else if (raw.startsWith("+") && file !== undefined) {
      added.push({ file, line, text: raw.slice(1) });
      line++;
    } else if (raw.startsWith(" ")) {
      line++;
    }
  }
  return added;
}
