---
name: shipwake-record
description: Turn queued GitHub pull requests and commits into Shipwake entries (tasks, technologies, learnings) with the Shipwake CLI. Use when asked to process, record or update the Shipwake queue, to log recent work, or after `shipwake collect`.
---

# shipwake-record

Shipwake is the owner's searchable log of their engineering work. `shipwake collect` queues the owner's own
merged PRs and their direct commits on central branches; you read each one and record what was done with
`shipwake add`. Commits of the owner's PRs are part of those PRs, and commits that reached a central branch
through someone else's PR (e.g. a release back-merge) are not queued at all; `collect` marks such
commits skipped if an older version had queued them. **The CLI is the only
writer**: never edit the SQLite file, never write SQL.

## Loop

0. Make **your own** temporary folder for the entry files, once per run: `mktemp -d "${TMPDIR:-/tmp}/shipwake-XXXXXX"`.
   It prints the folder's path (e.g. `/tmp/shipwake-k3Jd9Q`); use that exact path below. Other agents may be
   recording the same queue at the same time, each in its own folder: never write, list or delete files outside yours.
1. `shipwake queue --json --limit 20` gives `counts` and `pending` sources. Each source has `id`, `repo`,
   `kind` (pr/commit), `ref`, `title`, `url` and `read`: the exact `gh` commands to read it.
   `counts.awaiting_approval` are sources of repositories Shipwake found for the first time: they are not
   in `pending` and are not yours to record or skip. Tell the owner (`shipwake repos review --json`) and let
   them keep or exclude each repository; never run `shipwake repos approve|exclude` on your own.
2. Group pending sources by task: one **task per ticket**. Find the ticket key (e.g. `SHOP-123`) in the
   PR title, branch name, body or commit messages. Several PRs/commits with the same ticket in the same
   repo are one entry with several `sources`. **One PR with several tickets** (`SHOP-578, SHOP-580`) is
   one entry per ticket, each listing that same PR in `sources`; never put several keys in one `ticket`.
   No ticket: one entry per PR (or per coherent group of direct commits); Shipwake derives a stable key.
3. Read each source with its `read` commands (PR body, commits, files, review comments, the diff).
   Skim large diffs: you need what changed and why, not every line.
4. Before writing, check what exists: `shipwake search "<ticket or key words>" --json`. If the task is
   already recorded, add to it (same `repo` + `ticket`): entries upsert, they never duplicate.
5. Write the entry JSON (schema: `shipwake schema`) to a file **in your folder** with your file-writing tool, e.g.
   `/tmp/shipwake-k3Jd9Q/NW-482.json`, and run `shipwake add /tmp/shipwake-k3Jd9Q/NW-482.json --json`.
   Use a file, not a heredoc or a pipe: agent permissions often block `<<'EOF'` and `|`. An array of entries
   is accepted. Fix any validation error it reports in the file and run `shipwake add` again.
   If the result lists `ignored_technologies`, the owner marked those names "Not a technology": Shipwake
   dropped them on purpose. Do not add them again under another spelling (put the name in `keywords` if
   search should still find it).
6. Sources not worth an entry (version bumps, lockfile-only, reverts of nothing, merges of
   develop into main with no own change): `shipwake queue --skip <id> [<id>…] --note "dependency bump"`.
7. Repeat until `counts.pending` is 0. Delete each entry file once `shipwake add` accepted it, and at the
   end remove your folder with its exact path (`rm -r /tmp/shipwake-k3Jd9Q`): the files hold the owner's
   work data. Remove only your own folder, never a pattern such as `/tmp/shipwake-*`: it would delete the
   files of other agents still at work. Report progress every batch (done/pending) if the human is watching.
8. Finish with `shipwake tech review --json`: mention new technologies so the owner can keep, merge or mark them "Not a technology",
   and unused ones (`unused`: no task, no learning) they may want to delete.

## Fixing what is already recorded

Entries upsert by `(repo, ticket)` and learnings by title, so a wrong title or a technology that should
not be there cannot be fixed by adding again. Use the edit commands (`--json`, exit 2 on invalid input):

- `shipwake task edit ID [--title …] [--summary …] [--problem …] [--solution …] [--add-keyword K]… [--remove-keyword K]… [--add-tech NAME]… [--remove-tech NAME]…`
- `shipwake learning edit ID [--title …] [--body …] [--keywords K…] [--add-keyword K]… [--remove-keyword K]… [--tech NAME]… [--remove-tech NAME]…`
- `shipwake learning delete ID`; `shipwake tech delete NAME` (only once nothing uses it)
- `shipwake tech ignore NAME` only when the owner asks: "not a technology" removes it everywhere and makes
  `shipwake add` drop it from then on (`shipwake tech list --ignored`, undo with `shipwake tech unignore NAME`)
- `shipwake task split` lists tasks recorded with several tickets in one (before Shipwake 0.2.0);
  `shipwake task split ID` makes one task per ticket with copied text: then refine each with `task edit`
  and delete learnings that belong to another ticket.

`shipwake show ID --json` gives the ids of a task's learnings and, for each source, the other tasks it belongs to.

## Writing good entries

- **task**: what was done for the ticket. `title` short and specific ("Fix duplicated promotions after
  login", not "Bug fix"). `summary`: 2–5 sentences, what changed and why. `problem`: the symptom,
  with **exact error messages** and codes. `solution`: how, naming files, APIs, settings, commands.
- **learnings** are separate from tasks: the reusable insight someone would want next year on a
  different project. Zero is fine; most tasks have zero or one. A learning states a fact ("X happens
  because Y; do Z"), not a diary ("I fixed X"). Body: enough to apply it without the task.
- **technologies** are what the owner **wrote code for, configured or integrated in this change**. A system
  that is only mentioned, involved, or the source of an error (the tax service that rejected an address,
  the API whose outage triggered a fallback) is not a technology of the task: put its name in `keywords`,
  so search still finds it. When unsure whether the owner worked with something, prefer `keywords`.
  Use canonical product names, the most specific that applies, plus the platform
  (`SFRA` with `parent: "Salesforce Commerce Cloud"`). Shipwake has no built-in list of technologies: a
  name it has not seen is created as new for the owner to review, so do not invent variants. Spelling (case,
  punctuation) does not matter, and names the owner merged are aliases. Run `shipwake tech list --json` first
  and reuse the names already there. Kinds: language, framework, platform,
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
