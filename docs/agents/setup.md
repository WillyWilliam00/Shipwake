# Setting up Shipwake (for agents)

Goal: the owner says "set up Shipwake" and ends up with Shipwake installed and running on their machine (reachable from
their other devices too if they use Tailscale), the product skills installed, and their history queued and being
recorded.

Rules that apply throughout:

- Never log in or switch accounts for the human (`gh auth login`, `gh auth switch`, `tailscale up`,
  `tailscale login`): give them the exact command and wait.
- Never approve or exclude a repository for the human (`shipwake repos approve|exclude`): list the ones awaiting
  approval and let them decide.
- Never write SQL or edit the database, and never edit files in the installed app (`~/.local/share/shipwake/app/`):
  the `shipwake` CLI and the setup page are the only ways to change Shipwake's data and configuration.
- Do not clone the repository to install Shipwake: a clone is for developing Shipwake (see CONTRIBUTING.md).

## 1. Check the requirements

```sh
node --version          # 22.16 or newer
gh auth status          # logged in to the account whose work should be logged
command -v shipwake       # already installed?
```

If Node is missing or too old, or `gh` is missing or not logged in, tell the human what to do in one sentence each,
with the exact command, and wait for them to confirm:

- "Shipwake needs Node.js 22.16 or newer: install it from https://nodejs.org/ or with `mise use -g node@lts`, then tell
  me."
- "Shipwake reads your pull requests through the GitHub CLI. Please run `gh auth login` (pick the account whose work you
  want logged), then tell me."

If `shipwake` is already installed, skip to step 3 (`shipwake doctor --json` says what is missing).

## 2. Install

```sh
curl -fsSL https://github.com/WillyWilliam00/Shipwake/releases/latest/download/install.sh | sh -s -- --yes
```

It downloads the latest release, verifies its checksum (and its attestation when `gh` is logged in), extracts it to
`~/.local/share/shipwake/app/<version>` and links `~/.local/bin/shipwake`; no sudo. If it says `~/.local/bin` is not on
PATH, give the human the line it prints for their shell profile, and use `~/.local/bin/shipwake` meanwhile. If the
checksum or the attestation fails, stop and tell the human: never work around it.

## 3. Doctor

```sh
shipwake doctor --json
```

It returns `{ok, version, checks[], next}`. Each check has `id`, `ok`, `detail`, `fix`, `needs` (`"human"` or
`"agent"`) and `required`; `next` is the single next step. For a failed check with `needs: "human"`, send the human the
`fix` and wait; for `needs: "agent"`, run it yourself. Before the setup is done, `config`, `db` and `skills` fail:
steps 4 and 5 handle them.

Tailscale is optional (`network`, `required: false` unless the config says `network = "tailscale"`): without it Shipwake
runs in local-only mode, on `http://localhost:8790` of this machine. Tell the human once what Tailscale would add and go
on: "Without Tailscale Shipwake works on this machine only. If you want it on your phone and laptop too, run
`sudo tailscale up`, log in, and restart Shipwake."

Once a database exists, the warning `repos` (`required: false`) lists new repositories awaiting the owner's approval:
ask them, never decide yourself.

## 4. Start and hand over the setup page

```sh
shipwake start
```

It creates the config and the database if missing, runs the server in the foreground and prints URLs such as
`http://<machine>.<tailnet>.ts.net:8790/setup` (or `http://localhost:8790/setup` in local-only mode, which only opens
in a browser on this machine). Shipwake is reachable only while this process runs (Ctrl+C stops it; there is no automatic
start). Better, let the human run `shipwake start` in a terminal of their own; if you start it, do it in a terminal that
outlives your session (e.g. tmux) and tell the human where it runs. `shipwake start --json` prints the URLs and exits
right away when Shipwake already runs in another terminal.

Send the human the setup URL. The wizard walks them through the requirements, the GitHub account, the repositories and
exclusions, the central branches, the agent skills and the history, and ends with the addresses to open Shipwake from
their other devices.

### Configuring in chat instead (only if the human asks)

Ask only these questions, with defaults:

1. Which GitHub account's work should be logged? (list them with `gh auth status`; never switch accounts)
2. Any owners or repositories to exclude? Show the candidates first: `shipwake repos --github-user <login> --months 12 --all --json`.
3. Central branches? Default: main, master, staging, develop, production.

Then:

```sh
shipwake init --github-user <login> [--exclude <owner>] [--exclude <owner/pattern-*>] \
  [--include <owner/name>] [--branches main,develop] [--json]
```

`init` marks the setup as done and records this machine's Tailscale login as the owner of the web UI.
`--network local` keeps Shipwake on this machine even when Tailscale runs (default `auto`).

## 5. Product skills

The wizard's skills step installs them; if the human configured in chat, or `doctor` still reports `skills`:

```sh
shipwake skills install --json   # shipwake-record and shipwake-recall: a copy in ~/.agents/skills, a link for Claude Code
shipwake doctor --json           # should be ok now
```

`skills install` exits 3 when a skill folder exists that Shipwake did not create: it is left alone; tell the human the
path and let them move it. For an agent Shipwake does not know, ask for its skills folder and add `--skills-dir PATH`.
Your agent may need a restart to see new skills.

## 6. History

The wizard's last step queues the history. Without it, ask how far back (3, 6 or 12 months), then:

```sh
shipwake collect --since 6m --json      # queues PRs and direct commits; idempotent
shipwake queue --json                   # counts.pending: the work left; counts.awaiting_approval: new repositories
```

Process the queue with the **shipwake-record** skill in batches of about 20 sources, reporting progress after each batch
("120 of 340 recorded"). It is fine to stop and continue later: the queue persists. Sources of repositories awaiting
approval are not in the queue until the human keeps them (Keep / Exclude in the web UI, or `shipwake repos review`).

## 7. Daily update (if asked)

Schedule it with your platform's own scheduler following [daily-update.md](daily-update.md), run it once right away,
and send the first report.
