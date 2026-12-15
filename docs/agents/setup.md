# Setting up devlog (for agents)

Goal: the owner says "clone https://github.com/WillyWilliam00/devlog and set it up" and ends up with
devlog running on their machine (reachable from their other devices too if they use Tailscale), with their
history queued and being recorded.

Rules that apply throughout: never perform logins or account switches (`gh auth login`,
`gh auth switch`, `tailscale up`, `tailscale login`), never edit files in the clone, never write SQL.

## 1. Clone and check

```sh
git clone https://github.com/WillyWilliam00/devlog
cd devlog
./devlog doctor --json
```

Do not check out a branch or tag yourself: the first `./devlog start` moves the clone to the latest
release (step 3). Use `--dev` only if the human says they are developing devlog.

`doctor --json` returns `{ok, version, checks[], next}`; `version` has the running version and channel. Each check has `id`, `ok`, `detail`, `fix`, `needs`
(`"human"` or `"agent"`) and `required`. `next` is the single next step. Work through it until only
`config`, `link` and `skills` remain (those are handled below). Once a database exists, two warnings
(`required: false`) may appear: `repos` (new repositories awaiting the owner's approval: ask them, never
decide yourself) and `tickets` (tasks recorded before 0.2.0 with several tickets in one: `devlog task split
ID`, then refine each task).

## 2. Human-only fixes

For every failed required check with `needs: "human"` (Node.js missing or too old, `gh` missing or not
logged in, no coding agent), send the human the exact `fix` command, explain in one sentence why
devlog needs it, and wait for them to confirm. Then run `./devlog doctor --json` again.

Tailscale is optional (`tailscale` is a warning, `required: false`): without it devlog runs in local-only
mode, on `http://localhost:8790` of this machine. `network` in doctor says which mode applies. Tell the
human once what Tailscale would add (opening devlog from their other devices) and go on; do not wait for it.
It is required only when the config says `network = "tailscale"`.

Typical messages:

- "devlog reads your PRs through the GitHub CLI. Please run `gh auth login` (pick the account whose work you want logged), then tell me."
- "Without Tailscale devlog works on this machine only. If you want it on your phone and laptop too, run `sudo tailscale up`, log in, and restart devlog."

## 3. Start and hand over the setup page (default)

```sh
./devlog start
```

On the first start of a fresh clone it fetches the release tags and checks out the latest `vX.Y.Z`
(printing `devlog X.Y.Z (latest release)`). If it says the clone has local changes, tell the human and
do not discard them yourself. If no release exists yet it stays on `main` and warns that this is an
unreleased version; that is fine, mention it to the human.

It creates the config and database if missing, runs the server in the foreground and prints URLs such
as `http://<machine>.<tailnet>.ts.net:8790/setup` (or `http://localhost:8790/setup` in local-only mode,
which only works in a browser on this machine). devlog is reachable only while this process runs
(there is no automatic start; Ctrl+C stops it). If you start it, do so in a terminal that outlives your
session (e.g. tmux) and tell the human where it runs; better, let the human run `./devlog start` in a
terminal of their own. Send the human the URL. The wizard walks them through: requirements, GitHub
account, repositories and exclusions, central branches, skills and `devlog` on PATH, and history (with
the addresses to open devlog from their other devices).

## 4. Configuring in chat (only if the human asks)

Ask only these questions, with defaults:

1. Which GitHub account's work should be logged? (list them: `gh auth status`; never switch accounts)
2. Any owners or repositories to exclude? Show candidates first: `./devlog repos --github-user <login> --months 12 --all --json`.
3. Central branches? Default: main, master, staging, develop, production.

Then:

```sh
./devlog init --github-user <login> [--exclude <owner>] [--exclude <owner/pattern-*>] \
  [--include <owner/name>] [--branches main,develop] [--port 8790] [--json]
```

`init` marks the setup as done and records the owner's Tailscale login (from this machine) for web access.
`--network local` keeps devlog on this machine even when Tailscale runs (default `auto`).

## 5. Agent-fixable steps

```sh
./devlog link             # ~/.local/bin/devlog -> this clone, so `devlog` works from any repo
devlog skills install     # devlog-record and devlog-recall: a copy in ~/.agents/skills, a link for Claude Code
devlog doctor --json      # should be ok now
```

`skills install` exits 3 when a skill folder exists that devlog did not create (no `.devlog-version`): it
is left alone; tell the human the path and let them move it. For an agent devlog does not know, ask for its
skills folder and add `--skills-dir PATH`.

If `link` reports that `~/.local/bin` is not on PATH, give the human the line to add to their shell
profile. Send the human the web URLs (`devlog start --json` prints them, and exits right away if devlog
is already running in another terminal).

## 6. History

Ask how far back (3, 6 or 12 months), then:

```sh
devlog collect --since 6m --json      # queues PRs and direct commits; idempotent
devlog queue --json                   # counts.pending tells you the work left
```

Process the queue with the devlog-record skill in batches of about 20 sources, reporting progress after
each batch ("120 of 340 recorded"). It is fine to stop and continue later: the queue persists.

## 7. Daily update (if asked)

Schedule it with the platform's own scheduler following [daily-update.md](daily-update.md), run it
once right away, and send the first report.
