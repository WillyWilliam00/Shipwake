# Contributing

## Setup

```sh
git clone https://github.com/WillyWilliam00/devlog && cd devlog
cp examples/denylist.example.txt "$(git rev-parse --git-common-dir)/devlog-denylist.txt"   # then add your clients
npm ci                 # every workspace and the dev tools; also installs the git hooks (lefthook)
npm run dev            # the rewrite: backend on :8792 (watch) and Vite on :8793, proxying /api
npm test               # old tests (node:test) and Vitest in every workspace
npm run check          # format, lint, typecheck, knip, jscpd and tests, as CI runs them
npm run bundle         # the release archive, SHA256SUMS and install.sh in dist/release/, as CI builds them
npm run test:install   # install.sh, start, update, rollback and uninstall from local bundles, in a temporary HOME
./devlog demo && ./devlog start --demo --port 8791   # try the UI with invented data
./devlog start --dev   # your own instance from this checkout: stays on main (channel = "dev")
```

`main` is the development branch; installs run the latest release tag. Without `--dev`, the first
`./devlog start` of a clone switches it to the latest release (and refuses if you have local changes),
so always use `--dev` when you develop. On the dev channel `devlog update` does nothing: use `git pull`.

Requirements: Node.js 22.16 or newer (`node:sqlite` with FTS5, type stripping).

The first step gives the leak scan your own list of client names (see "Leak scan" below); do it once per clone,
every worktree of the clone shares it.

## Layout

devlog is being rewritten (phases and reasons in [docs/agents/decisions.md](docs/agents/decisions.md); rules for
agents in [AGENTS.md](AGENTS.md), `frontend/AGENTS.md` and `backend/AGENTS.md`). The new code lives in npm workspaces:
`frontend/` (React, Vite), `backend/` (Hono, Drizzle on node:sqlite, the CLI) and `shared/` (Zod schemas). Until it
replaces them, the old implementation below stays as it is:

- `src/` TypeScript run directly by Node (no build). `cli.ts` is the entry point, `server.ts` the HTTP API.
- `src/migrations/` SQL migrations, applied in order and recorded in `PRAGMA user_version`.
- `web/` the UI: vanilla JS modules, CSS, i18n strings in `web/i18n/`.
- `schema/entry.schema.json` the input of `devlog add`. `seed/aliases.toml` generic technology aliases.
- `skills/` the agent skills installed by `devlog skills install` (`src/skills.ts`; the `AGENTS` table lists
  every known agent: adding one is one row).

## Rules

- Old code: keep runtime dependencies at zero. New workspaces: only the libraries recorded in docs/agents/decisions.md, plus what a phase or the owner asks for.
- TypeScript must stay erasable (Node type stripping): no `enum`, `namespace`, parameter properties; `.ts` extensions in imports.
- Migrations are forward-only. Add `000N_description.sql`; never change one that has been released. devlog backs up the database before applying them.
- Generated files (`package-lock.json`, `skills-lock.json`, `routeTree.gen.ts`, `schema/entry.schema.json`, the migration `snapshot.json` files) are marked `linguist-generated` in `.gitattributes`: GitHub collapses them in pull request diffs, but they stay committed; regenerate them, never edit them by hand.
- Every database write goes through the same functions as the CLI; the web API reuses them.
- Tests create files only in `tempDir()` folders (`tests/helpers.ts`) or clean up with `t.after`; CI fails if a run leaves a `devlog-*` folder in the temp dir.
- Tests use invented data only. Never commit a database, a real config, or anything from a client repository.

## Guards and hooks

devlog is developed with AI agents, so the rules of [AGENTS.md](AGENTS.md) that protect data and decisions are
enforced by code. The agent hooks cover the agents configured for them (Claude Code, Codex and Cursor); the git hooks and CI
cover every agent and human.
They are a safety net, not a sandbox: a command assembled at run time can get past a pattern check, and review
still matters. Why each one exists: [docs/agents/decisions.md](docs/agents/decisions.md), "Rules enforced by code".

**Agent hooks** (scripts in `scripts/agent-hooks/`, rules and their tests in `scripts/agent-hooks/lib/`), run by
Claude Code from `.claude/settings.json`, by Codex from `.codex/hooks.json` and by Cursor from `.cursor/hooks.json`;
the same scripts, through one adapter per agent (`lib/harness.ts`). Codex asks you to review and trust new or changed project hooks the first time: open
`/hooks` and trust them. In Codex, file edits arrive as `apply_patch`, and the hooks read the touched files from the
patch. In Cursor, the guards run on `beforeShellExecution` and on `preToolUse` for `Write|Delete` and block if they
crash (`failClosed`); format and lint run on `afterFileEdit` and on `postToolUse` for `Write`; a failing stop check
sends the agent one follow-up message.

| Hook | When | What it does |
| ---- | ---- | ------------ |
| `guard-bash` | before a shell command | Refuses `gh auth switch\|login\|logout\|refresh` (not `gh auth token`), `tailscale up\|down\|login\|logout\|switch`, pushes to `main`, `--force`/`-f`/`+refspec` pushes (`--force-with-lease` is fine off main), `gh pr merge`, `gh repo edit\|delete\|rename\|archive`, `gh secret\|variable set\|delete`, `gh api -X PATCH\|PUT\|DELETE repos/…`, skipping git hooks (`--no-verify`, `LEFTHOOK=0`, `core.hooksPath`), `drizzle-kit push` (also through an npm script), `sqlite3` writes to a database outside `.dev/` and the temp folder, `rm -r` outside the worktree and the temp folder or on the worktree root, `.git` or `$HOME`, and any command naming the denylist file. |
| `guard-paths` | before a file edit (Edit, Write, MultiEdit, NotebookEdit; Codex `apply_patch`) | Refuses writes to the old `src/`, `web/`, `tests/` (until phase 4), `frontend/src/components/ui/` (shadcn), generated files (`routeTree.gen.ts`, `schema/entry.schema.json`, `backend/src/db/migrations/`, `package-lock.json`), `*.db*`, `.env*`, `config.toml`, `.git/`, `.claude/settings.local.json`, the denylist, `~/.config/devlog`, `~/.local/share/devlog` and the installed `devlog-*` skills. The message names the right way. |
| `fmt-lint-on-edit` | after a file edit | Runs Prettier and `eslint --fix` on the edited files and returns remaining ESLint errors to the agent. Says when `schema/entry.schema.json` no longer matches `shared/src/entry.ts` (`npm run devlog -- schema > schema/entry.schema.json`) and reminds of the migration generator after `backend/src/db/schema.ts`. |
| `stop-check` | when the agent finishes | If TypeScript files changed since the branch left main: typecheck the touched workspaces and `vitest related` on the changed files; failures keep the agent working. Skips when nothing relevant changed or the same files already passed. |
| `denylist-notice` | session start | Tells the agent, which tells you, when your clone has no denylist. |

**Git** (`lefthook.yml`, installed by `npm install` into the clone's common `.git/hooks`, so every worktree runs them):

- pre-commit: leak scan of the staged lines, Prettier and ESLint on staged files, typecheck.
- commit-msg: commitlint and a leak scan of the message.
- pre-push: refuses pushes to `main`, checks that new or removed dependencies come with a change to
  `docs/agents/decisions.md` (version bumps are exempt), typecheck, Vitest.

**CI**: everything above plus the `leaks` workflow (secrets in the pull request's diff, commit messages, title and
body; it runs again when you edit the title or body) and the dependency check in the `commitlint` job.

**When a rule is wrong**: change the rule in `scripts/agent-hooks/lib/` or `scripts/` together with its tests, in a
pull request. To get past an agent hook in the meantime, run the command yourself, or turn the hook off for yourself:
in Claude Code with your own `.claude/settings.local.json` (not committed; agents may not write it), in Codex from
`/hooks`, in Cursor from its hooks settings. Agents never disable or skip hooks; they
report the problem to you.

## Leak scan

devlog is public: names of the clients you work for, their projects, ticket prefixes and domains must never reach a
commit, a commit message, or a pull request title or body. `scripts/scan-leaks.ts` looks for two things:

- **secrets**: GitHub tokens (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`), Tailscale keys (`tskey-`),
  private key blocks and other high-confidence token shapes (AWS, Slack, OpenAI/Anthropic, Google, Stripe, npm);
- **your customer terms**, from your own denylist at `$(git rev-parse --git-common-dir)/devlog-denylist.txt`.

Each developer keeps their own list with their own clients, outside the repository: the file lives in the clone's
common git folder, which git never commits and every worktree of the clone shares. Start from
[examples/denylist.example.txt](examples/denylist.example.txt): one case-insensitive term or regular expression per
line, blank lines and `#` comments ignored. Without the file only secrets are scanned, and you are reminded (at most
once a day in the pre-commit hook, after `npm install`, and by the agent at the start of a Claude Code session). The
scan never prints the list or the matched text, only the file, line and kind of rule (secrets in redacted form).

The pre-commit and commit-msg hooks scan with your list. CI scans for secrets only, since the list never leaves your
machine. Run it by hand with `npm run scan-leaks -- --range origin/main..HEAD`.

## Manual macOS check before a release

CI runs on Ubuntu only (install.sh's macOS paths, `shasum`, BSD `tar` and the link switch, are covered by shellcheck
but never run there). Before merging a release pull request, check on a Mac with Node 22.16+, gh logged in and
Tailscale running, in a throwaway account or with your real devlog stopped:

1. On the release pull request's branch: `npm ci && npm run test:install` ends with "install test passed". It builds
   the bundle and runs install.sh, `devlog start`, update, rollback and uninstall with the Mac's own `sh`, `tar`,
   `shasum` and `ln`, in a temporary HOME (it needs `python3` for its local release server).
2. After the release is published: `curl -fsSL https://github.com/WillyWilliam00/devlog/releases/latest/download/install.sh | sh`
   prints "Checksum ok" and "Attestation ok", links `~/.local/bin/devlog` and says `Next: devlog start`.
3. `devlog doctor` reports Node, gh, Tailscale and the agent as ok and the version as `X.Y.Z (release)`.
4. `devlog start` prints the Tailscale URLs; the setup page opens from another device on the tailnet.
   With Tailscale stopped (or `--local`) it prints `http://localhost:8790/` and the page opens on the Mac only.
5. Walk the wizard: account, "Find my repos", branches, install skills, history; the last step lists the Tailscale
   addresses.
6. Ctrl+C in the `devlog start` terminal prints "stopping devlog…", returns to the prompt with exit code 0,
   and the page no longer loads; `devlog start` again brings it back with the same data.

## Commit messages and releases

Use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat: …` a new feature (minor version bump; before 1.0 also minor)
- `fix: …` a bug fix (patch)
- `docs: …`, `chore: …`, `build: …`, `test: …`, `refactor: …`, `ci: …` no release on their own

One commit per change: pull requests are merged with "Rebase and merge", so each commit reaches `main` and the
changelog as written. commitlint checks the messages (git hook and CI).
- `feat!: …` or a `BREAKING CHANGE:` footer for breaking changes

On every push to `main`, [release-please](https://github.com/googleapis/release-please) keeps a release
pull request up to date: it bumps the version in `package.json` (the single source of truth) and
updates `CHANGELOG.md`. Merging that pull request tags `vX.Y.Z` and publishes the GitHub Release;
the same workflow then builds the bundle from the tag (`npm run bundle`), smoke-tests it on Node 22.16, attests the
archive (`actions/attest-build-provenance`) and attaches `devlog-X.Y.Z.tar.gz`, `SHA256SUMS` and `install.sh` to the
release. Users get it with install.sh or `devlog update`. There is no npm publishing. Never create tags or
releases by hand: the assets job runs only for releases release-please made.
