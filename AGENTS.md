<!-- intent-skills:start -->

## Skill Loading

Use the repository’s installed Intent. If it is unavailable, report the missing dependency instead of downloading a replacement.
Before editing files for a substantial task:

- Run `npm exec --no -- intent list` from the workspace root to see available local skills.
- If a listed skill matches the task, run `npm exec --no -- intent load <package>#<skill>` before changing files.
- Use the loaded `SKILL.md` guidance while making the change.
- Monorepos: when working across packages, run the skill check from the workspace root and prefer the local skill for the package being changed.
- Multiple matches: prefer the most specific local skill for the package or concern you are changing; load additional skills only when the task spans multiple packages or concerns.

<!-- intent-skills:end -->

# Shipwake: instructions for agents

Shipwake turns a developer's merged PRs and commits into a searchable log of tasks, technologies and learnings (SQLite +
FTS5), with a web UI on the owner's machine (and, with Tailscale, on their other devices). You (Claude Code, Codex, …)
do the extraction with the bundled product skills; the `shipwake` CLI is the only thing that writes to the database.

## How Shipwake ships

Users install a release bundle (install.sh from the latest GitHub Release, or `shipwake update`): the server bundled by
tsdown, the built frontend and the product skills, in `~/.local/share/shipwake/app/<version>`, with the `shipwake` command
linked in `~/.local/bin`. Developers run the same code from the sources of a clone (`npm run dev`, `npm run shipwake`),
with their data in `.dev/`. Nobody needs a clone to use Shipwake.

## Where things are

```
frontend/   @shipwake/frontend  React app (Vite). Rules: frontend/AGENTS.md
  src/routes/               TanStack Router file routes, one file per page, thin
  src/features/<area>/      components + query hooks per area (tech, tasks, learnings, search, profile, setup, …)
  src/components/ui/        shadcn components (compose, do not edit)
  src/components/           our reusable components
  src/lib/                  hc API client, queryClient, utils
  e2e/                      Playwright tests and the README screenshots
backend/    @shipwake/backend   Node server + CLI. Rules: backend/AGENTS.md
  src/cli/commands/         one file per command
  src/server/               Hono app, auth (roles), routes/ one file per area; exports `type AppType`
  src/db/                   Drizzle schema, client, migrations
  src/services/             business logic used by both CLI and routes
  src/github/               collect, gh wrapper
  src/system/               tailscale, network, release/update, skills install
shared/     @shipwake/shared    Zod schemas and types used by both
skills/     product skills (shipwake-record, shipwake-recall), installed into users' homes by `shipwake skills install`
schema/     entry.schema.json, generated from shared/src/entry.ts (the input of `shipwake add`)
seed/       aliases.toml, generic technology aliases bundled with the app
release/    the bundle's launcher (bin/shipwake) and README; install.sh at the root
scripts/    dev, bundle, install test, leak scan and the agent hooks (scripts/agent-hooks/)
docs/       agents/ (setup, daily update, decisions) and images/ (README screenshots)
```

| You want to                                       | Read                                                                             |
| ------------------------------------------------- | -------------------------------------------------------------------------------- |
| Set Shipwake up for the owner ("set up Shipwake") | [docs/agents/setup.md](docs/agents/setup.md)                                     |
| Run the daily update (collect, record, report)    | [docs/agents/daily-update.md](docs/agents/daily-update.md)                       |
| Record queued PRs/commits                         | [skills/shipwake-record/SKILL.md](skills/shipwake-record/SKILL.md)               |
| Search past work                                  | [skills/shipwake-recall/SKILL.md](skills/shipwake-recall/SKILL.md)               |
| Understand why it is built this way               | [docs/agents/decisions.md](docs/agents/decisions.md)                             |
| Work on the frontend / the backend                | [frontend/AGENTS.md](frontend/AGENTS.md), [backend/AGENTS.md](backend/AGENTS.md) |
| Change Shipwake itself                            | [CONTRIBUTING.md](CONTRIBUTING.md)                                               |

## Never

- Never write to the database except through the CLI (`shipwake add`, `shipwake tech merge`, …). No SQL, no editing the `.db` file.
- Never approve or exclude a repository for the human (`shipwake repos approve|exclude`): tell them which repositories await approval and let them decide.
- Never log in or switch accounts for the human: no `gh auth login`, `gh auth switch`, `tailscale up`/`login`. Give them the exact command and wait.
- Never put customer data in the repository: no database, real config, repository names, code, tickets, commit messages or PR titles of the owner's clients, in code, tests, fixtures, docs, commits or PR descriptions. Screenshots, examples and tests use invented data (`shipwake demo`) only.
- Never run install.sh, `shipwake update` or `shipwake uninstall` for the owner unless they ask; when testing them, use a temporary `HOME`. Never create tags or GitHub Releases: release-please makes them, and the release workflow attaches the bundle.
- Never edit files in the installed app (`~/.local/share/shipwake/app/`): configuration and data live in `~/.config/shipwake` and `~/.local/share/shipwake`, and `shipwake update` replaces the app folder.

## Always

- One task per ticket (a ticket can span several PRs and commits; a PR with several tickets is one entry per ticket, same source). Learnings are separate from tasks: the reusable insight, not a diary of the work.
- Use `--json` and check exit codes: 0 ok, 1 error, 2 usage/validation, 3 needs attention (e.g. `doctor` found problems, `search` found nothing).
- Start with `shipwake doctor --json`: each failed check has `fix` and `needs` (`human` or `agent`), and `next` is the single next step.

## Working on this repository

Node >= 22.16 (node:sqlite with FTS5). `npm ci` installs every workspace.

| Command                                     | What it does                                                                           |
| ------------------------------------------- | -------------------------------------------------------------------------------------- |
| `npm run dev`                               | backend in watch mode (API on 8792) and Vite (8793, all interfaces, proxies `/api`)    |
| `npm run shipwake`                          | the CLI from the sources (`npm run shipwake -- search webhook`), data in `.dev/`       |
| `npm test`                                  | Vitest in every workspace and for the hooks and scripts                                |
| `npm run test:e2e`                          | builds the frontend, then Playwright (Chromium) against the real server on port 8794   |
| `npm run lint`                              | ESLint on the workspaces and scripts (`npm run format` / `format:check` for Prettier)  |
| `npm run typecheck`                         | tsc for the tooling (root tsconfig) and every workspace                                |
| `npm run knip`                              | unused files, exports and dependencies                                                 |
| `npm run jscpd`                             | copy-paste detection                                                                   |
| `npm run build`                             | production build of the frontend                                                       |
| `npm run screenshots -w @shipwake/frontend` | the README images in docs/images, from the demo data                                   |
| `npm run bundle`                            | the release archive (tsdown server + built frontend + skills) in `dist/release/`       |
| `npm run test:install`                      | install.sh, update, rollback and uninstall from local bundles in a temporary HOME      |
| `npm run check`                             | all of the above except dev, build, bundle, test:e2e and test:install, as CI runs them |

Ports: never 3773 or 8790 (an installed Shipwake); override with `SHIPWAKE_API_PORT` / `SHIPWAKE_WEB_PORT` (and
`SHIPWAKE_E2E_PORT` for Playwright). Stop every dev server you start. Lint, knip and jscpd cover only `frontend/`, `backend/`, `shared/` and `scripts/`.

- TypeScript everywhere, `strict`. The backend runs through Node type stripping: erasable syntax only (no enums,
  namespaces, parameter properties), import local files with the `.ts` extension.
- Add a dependency only when the owner asks; record why in [docs/agents/decisions.md](docs/agents/decisions.md).
- Tests use invented data, temporary folders or `:memory:` databases, and clean up after themselves.

### Commits and pull requests

- [Conventional Commits](https://www.conventionalcommits.org/), checked by commitlint (hook and CI): `feat:`, `fix:`,
  `docs:`, `chore:`, `build:`, `ci:`, `test:`, `refactor:`, `feat!:` for breaking changes.
- **One commit per change.** The owner merges with "Rebase and merge", so every commit lands on `main` as is and
  release-please builds the version and the changelog from them: each commit must build, pass the tests and say what
  it changes for a reader of the changelog. No "wip" or "fix review" commits: fold fixes into the commit they belong to.
- `feat:` and `fix:` release a new version; `chore:`, `build:`, `ci:`, `docs:`, `refactor:` and `test:` do not.
- Git hooks (lefthook): pre-commit scans the staged lines for secrets and customer terms, formats, lints and
  type-checks; commit-msg runs commitlint and scans the message; pre-push refuses `main` and runs the dependency check,
  the typecheck and Vitest. `npm install` installs them; `npm run hooks:install` does it by hand.

### Guards and hooks

Most rules above are also enforced by code ([CONTRIBUTING.md](CONTRIBUTING.md#guards-and-hooks) has the full list). The agent
hooks are the same scripts (`scripts/agent-hooks/`) in every agent that has them: Claude Code (`.claude/settings.json`),
Codex (`.codex/hooks.json`) and Cursor (`.cursor/hooks.json`).

| Hook                                      | What it does                                                                                                                                                                                                          |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `guard-bash` (before shell commands)      | Blocks gh/tailscale account changes, pushes to main and force-pushes, merges and repository settings, skipping git hooks, `drizzle-kit push`, `sqlite3` writes outside `.dev/` and temp, risky `rm -r`, the denylist. |
| `guard-paths` (before file edits)         | Blocks shadcn `components/ui/`, generated files, databases, `.env*`, `config.toml`, `.git/`, the user's Shipwake data and installed skills, the denylist.                                                             |
| `fmt-lint-on-edit` (after file edits)     | Prettier and `eslint --fix` on the edited file; remaining ESLint errors come back to you: fix them now. Flags a stale `schema/entry.schema.json` and reminds of migrations.                                           |
| `stop-check` (when you finish)            | Typecheck of the touched workspaces and `vitest related`; failures come back to you.                                                                                                                                  |
| `denylist-notice` (session start)         | When the clone has no customer denylist: tell the human once. Never create, read or fill it yourself.                                                                                                                 |
| lefthook pre-commit, commit-msg, pre-push | Leak scan, format, lint, typecheck, commitlint, no push to main, new dependencies recorded in decisions.md, Vitest.                                                                                                   |
| CI                                        | All of the above, plus the `leaks` workflow (secrets in the PR diff, commit messages, title and body).                                                                                                                |

- A blocked command or edit comes with the reason and the right way: follow it. If a rule is wrong, say so to the
  human; never disable, skip or work around a hook (`--no-verify`, `LEFTHOOK=0`, editing `.claude/settings.local.json`,
  rewriting the command to dodge the pattern). Humans change a rule in `scripts/agent-hooks/lib/` or `scripts/` with
  its tests, or turn a hook off for themselves (`.claude/settings.local.json`, Codex `/hooks`).
- The agent hooks cover only the agents configured above; git hooks and CI cover every agent and human. They are a safety net,
  not a sandbox: the rules apply even where no hook catches you.

### Skills: dev skills vs product skills

- **Product skills** (`skills/shipwake-*`) are part of Shipwake: `shipwake skills install` copies them into a user's home
  (`~/.agents/skills`, linked from `~/.claude/skills`). Change them as product code.
- **Dev skills** help the agents that build Shipwake and are never shipped:
  - `.agents/skills/` (read by Codex and other agents), linked from `.claude/skills/` (Claude Code), installed with
    `npx skills add … -p` and pinned in `skills-lock.json`: `shadcn` and `vercel-react-best-practices`. Update them
    with `npx skills update -p`.
  - TanStack Intent (block at the top of this file): skills shipped inside installed packages (TanStack, drizzle-kit,
    tsdown), allowed by `intent.skills` in package.json. `npm run skills:list` lists them.
- `.gitattributes` keeps dev skills out of source archives; the product installer installs only the names it lists
  (`skills/shipwake-*`), and the release asset contains only the built server, frontend and product skills.
