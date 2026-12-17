---
name: shipwake-recall
description: Search the owner's Shipwake (past tasks and learnings) before starting new work, debugging an error, or choosing an approach. Use when the task touches a technology, error message, API or repository the owner may have dealt with before, or when asked "have I done this before?".
---

# shipwake-recall

Shipwake holds what the owner did on past tickets and what they learned. Checking it first avoids
solving the same problem twice. It is read-only for this skill.

## When

- Before starting a ticket or feature: search its main technology plus the feature words.
- When you hit an error: search the exact error message or code.
- Before choosing a library, API or configuration approach the owner may have tried.

## How

```sh
shipwake search "<words>" --json        # tasks and learnings, best first, with highlighted snippets
shipwake show <task_id> --json          # the full task: summary, problem, solution, learnings, PR links
shipwake tech list --json               # technologies and how much work exists for each
```

- Queries are full-text: words are ANDed and prefix-matched. Technology aliases (names the owner
  merged into a technology) expand automatically: after a merge, `SFCC` also finds `Salesforce Commerce Cloud`.
- Try 2–3 short queries (error code; technology + concept; API name) rather than one long one.
- Learning results have `task_id`: open the task for context.
- Exit code 3 with no results is normal: say nothing was found and continue.

## Using what you find

Summarize the relevant past work in one or two sentences with the task title and link (PR URL from
`shipwake show`), then apply the learning. Mention when the past context differs (other platform version,
other repo). Never paste customer data from the log into public places.

If `shipwake` is not on PATH, try `~/.local/bin/shipwake` (install.sh links it there; the owner may still need to add
`~/.local/bin` to PATH). If Shipwake is not installed, tell the owner: install.sh is in the README of
https://github.com/WillyWilliam00/Shipwake.
