---
name: devlog-record
description: Turn queued GitHub pull requests and commits into devlog entries (tasks, technologies, learnings) with the devlog CLI. Use when asked to process, record or update the devlog queue, to log recent work, or after `devlog collect`.
---

# devlog-record

devlog is the owner's searchable log of their engineering work. `devlog collect` queues the owner's own
merged PRs and their direct commits on central branches; you read each one and record what was done with
`devlog add`. Commits of the owner's PRs are part of those PRs, and commits that reached a central branch
through someone else's PR (e.g. a release back-merge) are not queued at all; `collect` marks such
commits skipped if an older version had queued them. **The CLI is the only
writer**: never edit the SQLite file, never write SQL.

## Loop

1. `devlog queue --json --limit 20` gives `counts` and `pending` sources. Each source has `id`, `repo`,
   `kind` (pr/commit), `ref`, `title`, `url` and `read`: the exact `gh` commands to read it.
2. Group pending sources by task: one **task per ticket**. Find the ticket key (e.g. `SHOP-123`) in the
   PR title, branch name, body or commit messages. Several PRs/commits with the same ticket in the same
   repo are one entry with several `sources`. No ticket: one entry per PR (or per coherent group of
   direct commits); devlog derives a stable key.
3. Read each source with its `read` commands (PR body, commits, files, review comments, the diff).
   Skim large diffs: you need what changed and why, not every line.
4. Before writing, check what exists: `devlog search "<ticket or key words>" --json`. If the task is
   already recorded, add to it (same `repo` + `ticket`): entries upsert, they never duplicate.
5. Write the entry JSON (schema: `devlog schema`) and pipe it: `devlog add - --json <<'EOF' … EOF`.
   An array of entries is accepted. Fix any validation error it reports and retry.
6. Sources not worth an entry (version bumps, lockfile-only, reverts of nothing, merges of
   develop into main with no own change): `devlog queue --skip <id> [<id>…] --note "dependency bump"`.
7. Repeat until `counts.pending` is 0. Report progress every batch (done/pending) if the human is watching.
8. Finish with `devlog tech review --json`: mention new technologies so the owner can keep or merge them.

## Writing good entries

- **task**: what was done for the ticket. `title` short and specific ("Fix duplicated promotions after
  login", not "Bug fix"). `summary`: 2–5 sentences, what changed and why. `problem`: the symptom,
  with **exact error messages** and codes. `solution`: how, naming files, APIs, settings, commands.
- **learnings** are separate from tasks: the reusable insight someone would want next year on a
  different project. Zero is fine; most tasks have zero or one. A learning states a fact ("X happens
  because Y; do Z"), not a diary ("I fixed X"). Body: enough to apply it without the task.
- **technologies**: canonical product names, the most specific that applies, plus the platform
  (`SFRA` with `parent: "Salesforce Commerce Cloud"`). devlog normalizes aliases (SFCC, Demandware,
  B2C Commerce are one technology), so do not invent variants. Kinds: language, framework, platform,
  service, tool, library. Skip ubiquitous noise (Git, JSON) unless it is what the task was about.
- **keywords**: what someone would type to find this later and that is *not already in the text*:
  synonyms, error codes, API/class/function names, config keys, the other language's term
  (e.g. Italian and English).
- Never include secrets, tokens, customer personal data or credentials, even if they appear in a diff.
- Dates: use `merged_at` from the queue for sources; learnings default to the latest source date.

See [references/examples.md](references/examples.md) for good and bad extractions.

## Entry shape

```json
{
  "task": {"repo": "acme/shop", "ticket": "SHOP-123", "title": "…", "summary": "…",
           "problem": "…", "solution": "…", "keywords": ["…"]},
  "sources": [{"repo": "acme/shop", "kind": "pr", "ref": "512", "url": "…", "merged_at": "2026-12-01T10:00:00Z",
               "branch": "develop", "title": "…", "additions": 46, "deletions": 12}],
  "technologies": [{"name": "SFRA", "kind": "framework", "parent": "Salesforce Commerce Cloud"}],
  "learnings": [{"title": "…", "body": "…", "technologies": ["SFRA"], "keywords": ["…"]}]
}
```

Copy `url`, `merged_at`, `branch`, `additions`, `deletions` from the queue item so the source keeps them.
