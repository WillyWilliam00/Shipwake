# Shipwake

**Using an AI agent? Read [AGENTS.md](AGENTS.md) first.**

Shipwake is a searchable log of your engineering work, built from GitHub by an AI agent. It reads your merged pull
requests and the commits you pushed to central branches, and your coding agent (Claude Code, Codex or any agent that
reads [Agent Skills](https://agentskills.io)) turns them into **tasks** (what you did, one per ticket),
**technologies** (what you did it with) and **learnings** (what you would want to know next time). Everything lands
in a local SQLite database with full-text search, and a small web UI makes it browsable on your machine, or from your
laptop and phone over Tailscale.

![Recent work, grouped by week and repository](docs/images/home-light.png)

Months later, "how did we fix that cache bug?" or "have I used this API before?" usually means digging through pull
requests across a dozen repositories. Shipwake keeps the answer: the problem, the solution, the exact error message and
the lesson, searchable by any of the names a technology goes by (search `SFCC`, find `Demandware`). Before starting
new work, your agent can search it too.

## Built for agentic development

Shipwake is built for AI agents on both sides.

- **Using it.** An agent does the reading and judging. With the bundled `shipwake-record` skill it turns the queue of
  merged pull requests and commits into tasks, technologies and learnings; with `shipwake-recall` it searches your past
  work before starting something new. The `shipwake` CLI is the only thing that writes to the database, through one
  validated entry format ([`schema/entry.schema.json`](schema/entry.schema.json)), and every command speaks JSON with
  meaningful exit codes.
- **Developing it.** Agents work under [AGENTS.md](AGENTS.md) rules for the repository and for each workspace, with
  development skills for the libraries it uses, and guards that do not rely on the agent remembering: agent hooks
  (Claude Code, Codex, Cursor) that block dangerous commands and protected files and lint every edit, git hooks that
  scan for secrets and customer data and refuse pushes to `main`, ESLint rules for the architecture, and CI. See
  [CONTRIBUTING.md](CONTRIBUTING.md#guards-and-hooks).

## What it looks like

All screenshots use invented demo data (`shipwake demo`).

| Search, as you type, with highlighted matches | A task: summary, problem, solution, learnings, sources |
| --------------------------------------------- | ------------------------------------------------------ |
| ![Search](docs/images/search-light.png)       | ![A task](docs/images/task-light.png)                  |

| New technologies to review: keep, merge or "not a technology"       | Ctrl+K / ⌘K: jump to any task, learning or page  |
| ------------------------------------------------------------------- | ------------------------------------------------ |
| ![Technology review in dark mode](docs/images/tech-review-dark.png) | ![Command palette](docs/images/palette-dark.png) |

| Your profile: totals over a period, compared with the one before | Activity per day and the technologies you use most                                           |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| ![Your profile](docs/images/profile-light.png)                   | ![Activity heatmap and technology usage in dark mode](docs/images/profile-activity-dark.png) |

| The setup wizard (also the Settings page)    |
| -------------------------------------------- |
| ![Setup wizard](docs/images/setup-light.png) |

On the phone:

<p>
  <img src="docs/images/phone-search-light.png" alt="Search on a phone, light mode" width="260">
  <img src="docs/images/phone-home-dark.png" alt="Recent work on a phone, dark mode" width="260">
</p>

## Requirements

- **Linux or macOS**, with `curl` (or `wget`) and `tar`
- **Node.js 22.16 or newer** (Shipwake uses the built-in `node:sqlite` with FTS5; nothing else to install)
- **[GitHub CLI](https://cli.github.com/)** (`gh`), logged in to the account whose work you want logged
- **[Claude Code](https://claude.com/claude-code)**, **[Codex](https://developers.openai.com/codex)** or another
  coding agent that reads [Agent Skills](https://agentskills.io) (Gemini CLI, Cursor, Copilot, OpenCode, …) to do the
  recording
- **[Tailscale](https://tailscale.com/download)** (optional), to open Shipwake from your other devices. Without it
  Shipwake works on this machine only (see [Data and privacy](#data-and-privacy))

## Install

```sh
curl -fsSL https://github.com/WillyWilliam00/Shipwake/releases/latest/download/install.sh | sh
```

Or tell your agent "set up Shipwake" ([docs/agents/setup.md](docs/agents/setup.md) has its steps).

The script needs no sudo. It checks Node, downloads the latest release (`shipwake-<version>.tar.gz`: the server, the
web UI and the agent skills, every dependency included, so there is no `npm install`), verifies its SHA-256 checksum
and, when `gh` is installed and logged in, its
[GitHub artifact attestation](https://docs.github.com/en/actions/security-for-github-actions/using-artifact-attestations),
then extracts it to `~/.local/share/shipwake/app/<version>` and links `~/.local/bin/shipwake`. If `~/.local/bin` is not on
your PATH it tells you the line to add. Options: `--version X.Y.Z`, `--prefix DIR` (instead of `~/.local`) and
`--yes` (no question); pass them with `curl … | sh -s -- --version 1.2.3`. Running it again is safe.

**By hand.** From the [Releases](https://github.com/WillyWilliam00/Shipwake/releases) page, download
`shipwake-<version>.tar.gz` and `SHA256SUMS`, then:

```sh
sha256sum --check --ignore-missing SHA256SUMS      # macOS: shasum -a 256 --check --ignore-missing SHA256SUMS
gh attestation verify shipwake-<version>.tar.gz --repo WillyWilliam00/Shipwake
tar -xzf shipwake-<version>.tar.gz && shipwake-<version>/bin/shipwake start
```

The attestation proves the archive was built from this repository by its release workflow. A copy extracted by hand
is updated by hand: `shipwake update` manages the copies install.sh made.

**With [mise](https://mise.jdx.dev).** `mise use -g github:WillyWilliam00/Shipwake` installs the same archive; mise
verifies the checksum and the attestation itself, and updates with `mise upgrade`.

## First run

```sh
shipwake start
```

`shipwake start` creates the config and the database, runs the server in the foreground and prints the setup page URL:
`http://<machine>.<tailnet>.ts.net:8790/setup` with Tailscale, `http://localhost:8790/setup` without it. The wizard
checks the requirements, lets you pick the GitHub account, the repositories and the central branches, installs the
agent skills and queues your history. Then paste the sentence it shows into your agent: it records the queue.

Shipwake is reachable while `shipwake start` runs; Ctrl+C stops it. There is no automatic start at login: keep it in a
terminal (or tmux) on the machine.

## Daily use

```sh
shipwake collect                  # queue new merged PRs and central-branch commits (since the last collect)
```

Then ask your agent to "record the Shipwake queue": the `shipwake-record` skill works through it, one task per ticket (a
pull request that closes three tickets becomes three tasks sharing it), learnings kept separate, canonical technology
names, keywords with synonyms and error messages. A repository Shipwake sees for the first time waits for you: Keep or
Exclude it in the web UI (or `shipwake repos review`); your agent never decides for you.

To find something, search in the web UI, press Ctrl+K (⌘K) anywhere, run `shipwake search "webhook retry"`, or ask your
agent, which uses the `shipwake-recall` skill. Fix what the agent got wrong with Edit in the web UI, `shipwake task edit`
or `shipwake learning edit|delete`; review new technologies on the Technologies page (keep, merge into another, or
"Not a technology", which removes the name everywhere).

**Your profile** (the Profile page) shows what your recorded work says about you over a period (30 days, 3 or 12
months, all time or a custom range): tasks, pull requests, commits and active days compared with the period before, a
heatmap of your activity per day (select a day to see what you did), the technologies you use most and whether each
is new, growing or fading, and your work per repository. A technology's page shows its use over time. It is computed
from what is recorded: there is nothing to fill in.

To have it done every day, ask your agent to schedule [the daily update](docs/agents/daily-update.md): collect,
record, and send you a short report (`shipwake report`).

```text
shipwake start [--local] | serve | init | doctor | skills install|status|uninstall
shipwake update [--check|--rollback] | uninstall [--purge]
shipwake collect [--since 6m] | repos [review|approve|exclude] | queue | add FILE|- | schema
shipwake search QUERY | show ID | task edit|split | learning edit|delete
shipwake tech list|show|review|merge|delete|ignore|unignore
shipwake report [--since 1d] | demo | migrate
```

Every command takes `--json`. Exit codes: 0 ok, 1 error, 2 usage or invalid input, 3 needs attention (`doctor`
found problems, `search` found nothing, …). `shipwake --help` and `shipwake <command> --help` have the details.

## Update, rollback, uninstall

```sh
shipwake update --check      # what's new, without changing anything (exit code 3 when there is a newer release)
shipwake update              # download, verify and install the latest release beside the current one; then restart shipwake start
shipwake update --rollback   # back to the version you had before the last update
shipwake uninstall           # remove shipwake, its command and its skills; keeps your database and config
shipwake uninstall --purge   # also delete the database and the config (asks to confirm)
```

`shipwake update` verifies the download exactly like install.sh, refreshes the agent skills, keeps the previous version
for `--rollback` and removes older ones. The database is backed up (`shipwake.db.bak-*`) before a new version migrates
it, at its first start. `shipwake doctor` and the web UI footer show the running version, e.g. `0.5.0 (release)`; the
web UI tells the owner when a new version is out (checked at most once a day; `update_check = false` in the config
turns it off).

## Data and privacy

Everything stays on your machine: Shipwake has no account, no cloud service and no telemetry. It talks to GitHub through
your own `gh` (and to the GitHub Releases API to look for updates); the reading and judging is done by the coding
agent you already use.

| What          | Where                                                                                                             |
| ------------- | ----------------------------------------------------------------------------------------------------------------- |
| Database      | `~/.local/share/shipwake/shipwake.db` (plus backups before migrations)                                            |
| Configuration | `~/.config/shipwake/config.toml` ([example](examples/config.example.toml))                                        |
| The app       | `~/.local/share/shipwake/app/<version>`, replaced by `shipwake update`                                            |
| The command   | `~/.local/bin/shipwake`                                                                                           |
| Agent skills  | `~/.agents/skills/shipwake-*`, linked from `~/.claude/skills/` (and `$CLAUDE_CONFIG_DIR/skills/`) for Claude Code |

`$XDG_DATA_HOME` and `$XDG_CONFIG_HOME` are respected. The app folder holds no data, so updating or reinstalling never
touches it.

Shipwake has no passwords and never listens on all interfaces (`0.0.0.0`). It runs in one of two modes, which
`shipwake start` and `shipwake doctor` report:

- **Local only** (Tailscale is not running, `shipwake start --local`, or `network = "local"` in the config): the server
  listens on `127.0.0.1` only. Open `http://localhost:8790/` on this machine; you are the owner and nobody else can
  reach it.
- **Tailscale** (optional, when Tailscale is running): the server also listens on your Tailscale address and asks
  `tailscale whois` who is calling. Your own devices can do everything; other people on your tailnet can read (or
  nothing, with `others = "none"`). Open it at `http://<machine>.<tailnet>.ts.net:8790/`.

`network = "auto"` (the default) picks Tailscale when it is running; `network = "tailscale"` makes `shipwake start`
refuse to run without it.

**Agent skills.** `shipwake skills install` (or the wizard's skills step) puts `shipwake-record` and `shipwake-recall` in
`~/.agents/skills/`, the shared folder read by Codex, Gemini CLI, Cursor, GitHub Copilot, OpenCode and others, and
links them from `~/.claude/skills/` when Claude Code is installed (and from `$CLAUDE_CONFIG_DIR/skills/` too when that is set). `--agent ID` and `--skills-dir PATH` add more
places, `--copy` writes copies instead of links; `shipwake skills status` shows where they are. Shipwake never overwrites
or deletes a skill folder it did not create.

## How it works

```
 GitHub ──gh──▶ shipwake collect ──▶ queue (sources)
                                      │
                                      ▼  shipwake-record skill
                          your agent reads each PR/commit
                                      │  shipwake add (validated JSON, one transaction)
                                      ▼
            SQLite: tasks · learnings · technologies + aliases · FTS5 index
                     │                         │
         shipwake search / report        web UI (localhost, + Tailscale)
         (CLI, shipwake-recall skill)    (owner: everything, tailnet: read-only)
```

Repositories are found with GitHub search (your merged pull requests and authored commits), minus your exclusions,
plus repositories you add by hand. For each one Shipwake queues your merged pull requests and your direct commits and
merges on central branches; collecting again never duplicates anything.

## Develop

Shipwake is a TypeScript monorepo (React and Vite, Hono, Drizzle on `node:sqlite`). To work on it, clone the repository
and run it from the sources: `npm ci`, `npm run dev`, `npm run shipwake -- <command>`. Setup, layout, rules, the guards
and the release process are in [CONTRIBUTING.md](CONTRIBUTING.md); the reasons behind the choices in
[docs/agents/decisions.md](docs/agents/decisions.md).

## License

[MIT](LICENSE)
