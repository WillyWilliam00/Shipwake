# devlog: instructions for agents

devlog turns a developer's merged PRs and commits into a searchable log of tasks, technologies and
learnings (SQLite + FTS5), with a web UI on the owner's machine (and, with Tailscale, on their other devices). It runs from this git clone
with Node.js (TypeScript, no build step). You (Claude Code, Codex, …) do the extraction with the
bundled skills; the `devlog` CLI is the only thing that writes to the database.

## Never

- Never write to the database except through the CLI (`devlog add`, `devlog tech merge`, …). No SQL, no editing the `.db` file.
- Never approve or exclude a repository for the human (`devlog repos approve|exclude`): tell them which repositories await approval and let them decide.
- Never log in or switch accounts for the human: no `gh auth login`, `gh auth switch`, `tailscale up`/`login`. Give them the exact command and wait.
- Never commit or publish a database, a real config, or customer data (repository names, code, tickets of the owner's clients). Screenshots and examples use `devlog demo` data only.
- Never check out branches or tags in the owner's clone or `git pull` it: installs follow the latest release (the first `./devlog start` moves a fresh clone there, then only `devlog update` changes it). `main` is the development branch, used only with `./devlog start --dev` (`channel = "dev"`).
- Never edit files in the clone the owner runs devlog from: configuration and data live in `~/.config/devlog` and `~/.local/share/devlog`, and local changes block `devlog update`.

## Always

- One task per ticket (a ticket can span several PRs and commits; a PR with several tickets is one entry per ticket, same source). Learnings are separate from tasks: the reusable insight, not a diary of the work.
- Use `--json` and check exit codes: 0 ok, 1 error, 2 usage/validation, 3 needs attention (e.g. `doctor` found problems, `search` found nothing).
- Start with `./devlog doctor --json`: each failed check has `fix` and `needs` (`human` or `agent`), and `next` is the single next step.

## Where things are

| You want to                                            | Read                                                           |
| ------------------------------------------------------ | -------------------------------------------------------------- |
| Set devlog up for the owner ("clone it and set it up") | [docs/agents/setup.md](docs/agents/setup.md)                   |
| Run the daily update (collect, record, report)         | [docs/agents/daily-update.md](docs/agents/daily-update.md)     |
| Record queued PRs/commits                              | [skills/devlog-record/SKILL.md](skills/devlog-record/SKILL.md) |
| Search past work                                       | [skills/devlog-recall/SKILL.md](skills/devlog-recall/SKILL.md) |
| Understand why it is built this way                    | [docs/agents/decisions.md](docs/agents/decisions.md)           |
| Change devlog itself                                   | [CONTRIBUTING.md](CONTRIBUTING.md)                             |

## Working on this repository

- `npm ci`, then `npm test` (node:test) and `npm run typecheck` (tsc). Node >= 22.16.
- TypeScript runs through Node type stripping: erasable syntax only (no enums, namespaces, parameter properties); import local files with the `.ts` extension.
- The web UI in `web/` is vanilla JS with native ES modules and no build step.
- Commit messages follow Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `feat!:` for breaking changes); release-please derives versions and the changelog from them. See CONTRIBUTING.md.
- Database changes are new files in `src/migrations/` (forward-only; never edit a released one).
