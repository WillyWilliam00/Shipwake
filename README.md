# devlog

**Using an AI agent? Read [AGENTS.md](AGENTS.md) first.**

A searchable log of your engineering work, built from GitHub. devlog reads your merged pull requests and
the commits you pushed to central branches, and an AI agent (Claude Code or Codex) turns them into
**tasks** (what you did, per ticket), **technologies** (what you did it with) and **learnings** (what you
would want to know next time). Everything lands in a local SQLite database with full-text search, and a
small web UI makes it browsable on this machine, or from your laptop and phone over Tailscale.

![Recent work, grouped by week and repository](docs/images/dashboard-light.png)

## Why

Months later, "how did we fix that cache bug?" or "have I used this API before?" usually means digging
through PRs across a dozen repositories. devlog keeps the answer: the problem, the solution, the exact
error message, and the lesson, searchable by any of the names a technology goes by (search `SFCC`, find
`Demandware`). Before starting new work, your agent can search it too.

## What it looks like

All screenshots use invented demo data (`devlog demo`).

| Search, live with highlighted matches | A technology: learnings first, then tasks |
|---|---|
| ![Search](docs/images/search-light.png) | ![Technology detail](docs/images/tech-dark.png) |

| A task: one PR shared by two tickets, editable learnings | New repositories wait for Keep / Exclude (dark mode) |
|---|---|
| ![Task detail](docs/images/task-light.png) | ![Dashboard in dark mode with a repository awaiting approval](docs/images/dashboard-dark.png) |

| Setup wizard (also the Settings page) |
|---|
| ![Setup wizard](docs/images/setup-light.png) |

On the phone:

<p>
  <img src="docs/images/mobile-light.png" alt="Search on a phone, light mode" width="260">
  <img src="docs/images/mobile-dark.png" alt="Recent work on a phone, dark mode" width="260">
</p>

## Requirements

- **Node.js 22.16 or newer** (devlog uses the built-in `node:sqlite` with FTS5; nothing else to install)
- **[GitHub CLI](https://cli.github.com/)** (`gh`), logged in to the account whose work you want logged
- **[Tailscale](https://tailscale.com/download)** (optional), up on the machine and on the devices you browse
  from, to open devlog from your other devices. Without it devlog works on this machine only (see [Access](#access))
- **[Claude Code](https://claude.com/claude-code)**, **[Codex](https://developers.openai.com/codex)** or another
  coding agent that reads [Agent Skills](https://agentskills.io) (Gemini CLI, Cursor, Copilot, OpenCode, …) to do the extraction
- Linux or macOS, with `curl` (or `wget`) and `tar`

## Install

```sh
curl -fsSL https://github.com/WillyWilliam00/devlog/releases/latest/download/install.sh | sh
devlog start            # or tell your agent: "set up devlog" (AGENTS.md has the steps)
```

The script needs no sudo and works on Linux and macOS. It checks Node, downloads the latest release
(`devlog-<version>.tar.gz`: the server, the web UI and the agent skills, every dependency included, so there is no
`npm install`), verifies its SHA-256 checksum and, when `gh` is installed and logged in, its
[GitHub artifact attestation](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations),
then extracts it to `~/.local/share/devlog/app/<version>` and links `~/.local/bin/devlog`. If `~/.local/bin` is not on
your PATH it tells you the line to add. Options: `--version X.Y.Z`, `--prefix DIR` (instead of `~/.local`), `--yes`
(no question); pass them with `curl … | sh -s -- --version 1.2.3`. Running it again is safe.

By hand, from the [Releases](https://github.com/WillyWilliam00/devlog/releases) page: download
`devlog-<version>.tar.gz` and `SHA256SUMS`, then

```sh
sha256sum --check --ignore-missing SHA256SUMS      # macOS: shasum -a 256 --check --ignore-missing SHA256SUMS
gh attestation verify devlog-<version>.tar.gz --repo WillyWilliam00/devlog
tar -xzf devlog-<version>.tar.gz && devlog-<version>/bin/devlog start
```

The attestation proves the archive was built from this repository by its release workflow. A copy extracted by hand
is updated by hand (`devlog update` manages the copies install.sh made). With [mise](https://mise.jdx.dev),
`mise use -g github:WillyWilliam00/devlog` installs the same archive (mise verifies the checksum and the attestation
itself, and updates with `mise upgrade`).

`devlog start` creates the config and the database, runs the server in the foreground and prints the
setup page URL: `http://<machine>.<tailnet>.ts.net:8790/setup` with Tailscale, `http://localhost:8790/setup`
without it. The wizard checks the requirements, lets you pick the GitHub account, the repositories and the central
branches, installs the agent skills and queues your history. Then paste the sentence it shows into Claude Code or
Codex.

devlog is reachable while `devlog start` runs; Ctrl+C stops it. There is no automatic start at login
for now: keep it in a terminal (or tmux) on the machine.

## Upgrade, rollback, uninstall

```sh
devlog update --check      # what's new, without changing anything (exit code 3 when there is a newer release)
devlog update              # download, verify and install the latest release beside the current one; then restart devlog start
devlog update --rollback   # back to the version you had before the last update
devlog uninstall           # remove devlog, its command and its skills; keeps your database and config
devlog uninstall --purge   # also delete the database and the config (asks to confirm)
```

`devlog update` verifies the download exactly like the install script, keeps the previous version for
`--rollback` and removes older ones. The database is backed up (`devlog.db.bak-*`) before the new version migrates
it, at its first start. `devlog doctor` and the web UI footer show the running version, e.g. `0.5.0 (release)`; the
web UI shows a small notice to the owner when a new version is out (checked at most once a day;
`update_check = false` in the config turns it off).

Your data never lives in the app folder: the database is `~/.local/share/devlog/devlog.db`, the configuration
`~/.config/devlog/config.toml`.

## Develop

To work on devlog itself, clone the repository and run it from the sources (`npm ci`, `npm run dev`,
`npm run devlog -- <command>`): it reports itself as a development build and is updated with git. See
[CONTRIBUTING.md](CONTRIBUTING.md).

## How it works

```
 GitHub ──gh──▶ devlog collect ──▶ queue (sources)
                                      │
                                      ▼  devlog-record skill
                          Claude Code / Codex reads each PR/commit
                                      │  devlog add (validated JSON, one transaction)
                                      ▼
            SQLite: tasks · learnings · technologies + aliases · FTS5 index
                     │                         │
         devlog search / report        web UI on 127.0.0.1 (+ Tailscale IP)
         (CLI, devlog-recall skill)    (owner: everything, tailnet: read-only)
```

- **Collect.** Repositories are found with GitHub search (your merged PRs and authored commits), minus
  your exclusions, plus manual additions. For each, devlog queues your merged PRs and your direct commits
  and merges on central branches. Re-running never duplicates anything. A repository seen for the first
  time waits for your approval (a notice in the web UI, `devlog repos review`): Keep it and its work goes to
  your agent, Exclude it and it is left out from then on.
- **Record.** Your agent works through the queue with the `devlog-record` skill: one task per ticket (a PR
  that closes three tickets becomes three tasks sharing that PR), learnings kept separate, canonical technology names, keywords with synonyms and error messages.
  The CLI validates every entry against [`schema/entry.schema.json`](schema/entry.schema.json).
- **Find.** `devlog search`, the web UI, or your agent with the `devlog-recall` skill.
- **Correct.** `devlog task edit` and `devlog learning edit|delete` (or Edit / Delete on a learning in the
  web UI) fix what the agent got wrong; search follows every change. A name that is not a technology for
  you ("Not a technology" in the web UI, `devlog tech ignore NAME`) is removed everywhere and dropped from
  every later entry; Settings lists those names with an Undo.
- **Daily.** Schedule [the daily update](docs/agents/daily-update.md) (collect, record, `devlog report`,
  send the summary) with your agent platform's scheduler or cron.

## Access

devlog has no passwords and never listens on all interfaces (`0.0.0.0`). It runs in one of two modes, which
`devlog start` and `devlog doctor` report:

- **Tailscale** (Tailscale is running): the server listens on localhost and your Tailscale address and asks
  `tailscale whois` who is calling. Your devices can do everything; other people on your tailnet can read
  (or nothing, if you prefer: `others = "none"`). Open it at `http://<machine>.<tailnet>.ts.net:8790/`.
- **Local only** (Tailscale is not running, `devlog start --local`, or `network = "local"` in the config):
  the server listens on `127.0.0.1` only. Open `http://localhost:8790/` on this machine; you are the owner and
  nobody else can reach it. Start Tailscale and restart devlog to open it from your other devices.

`network = "auto"` (the default) picks Tailscale when it is running. `network = "tailscale"` makes
`devlog start` refuse to run without it, if you would rather notice than fall back to local only.

## Agent skills

`devlog skills install` (or the wizard's skills step) installs the `devlog-record` and `devlog-recall`
skills where your agents find them:

- a copy in `~/.agents/skills/`, the shared folder read by Codex, Gemini CLI, Cursor, GitHub Copilot,
  OpenCode, Amp, Goose, Windsurf, Cline, Kiro CLI, Factory Droid and others;
- a symlink to that copy in `~/.claude/skills/` (or `$CLAUDE_CONFIG_DIR/skills`) if Claude Code is installed,
  since it reads only its own folder.

`--skills-dir PATH` adds a folder for an agent devlog does not know, `--agent claude` installs the link
even before Claude Code is detected, and `--copy` writes copies instead of symlinks; all three are saved in
the config. `devlog update` refreshes the skills, `devlog skills status` shows where they are and whether
they are current, and `devlog skills uninstall` removes them. devlog never overwrites or deletes a skill
folder it did not create (it marks its own with a `.devlog-version` file); it reports it instead.

An agent that reads both `~/.claude/skills` and `~/.agents/skills` may list each devlog skill twice; both
entries are the same files.

## Commands

```text
devlog start [--local] | serve | init | doctor | skills install|status|uninstall
devlog update [--check|--rollback] | uninstall [--purge]
devlog collect [--since 6m] | repos [review|approve|exclude] | queue [--skip ID…] | add FILE|- | schema
devlog search QUERY | show ID | task edit|split | learning edit|delete | tech list|show|review|merge|delete
devlog tech list --ignored
devlog tech ignore NAME
devlog tech unignore NAME
devlog report [--since 1d]
devlog demo | migrate
```

Every command takes `--json`. Exit codes: 0 ok, 1 error, 2 usage or invalid input, 3 needs attention.
`devlog --help` has the details.

Config: `~/.config/devlog/config.toml` ([example](examples/config.example.toml)). Data:
`~/.local/share/devlog/devlog.db` (plus automatic backups before migrations).

## Built for agentic development

devlog is built for AI agents on both sides.

- **Using it**: an agent does the reading and judging. With the bundled `devlog-record` skill it turns the queue of
  merged PRs and commits into tasks, technologies and learnings; with `devlog-recall` it searches your past work
  before starting something new. The `devlog` CLI is the only thing that writes to the database, through one
  validated entry format.
- **Developing it**: agents work under [AGENTS.md](AGENTS.md) rules for the repository and for each workspace, with
  development skills for the libraries it uses, and deterministic guards that do not rely on the agent remembering:
  agent hooks (Claude Code, Codex, Cursor) that block dangerous commands and protected files and lint every edit,
  git hooks that scan for secrets and customer data and refuse pushes to `main`, ESLint rules for the architecture,
  and CI. See
  [CONTRIBUTING.md](CONTRIBUTING.md#guards-and-hooks).

## More

- [AGENTS.md](AGENTS.md): rules and entry points for AI agents
- [docs/agents/setup.md](docs/agents/setup.md), [daily-update.md](docs/agents/daily-update.md), [decisions.md](docs/agents/decisions.md)
- [CONTRIBUTING.md](CONTRIBUTING.md): development, Conventional Commits, releases

MIT licensed.
