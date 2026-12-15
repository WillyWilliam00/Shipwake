# Contributing

## Setup

```sh
git clone https://github.com/WillyWilliam00/devlog && cd devlog
npm ci                 # dev tools only: TypeScript and Node types
npm test               # node:test
npm run typecheck      # tsc --noEmit
./devlog demo && ./devlog start --demo --port 8791   # try the UI with invented data
./devlog start --dev   # your own instance from this checkout: stays on main (channel = "dev")
```

`main` is the development branch; installs run the latest release tag. Without `--dev`, the first
`./devlog start` of a clone switches it to the latest release (and refuses if you have local changes),
so always use `--dev` when you develop. On the dev channel `devlog update` does nothing: use `git pull`.

Requirements: Node.js 22.16 or newer (`node:sqlite` with FTS5, type stripping).

## Layout

- `src/` TypeScript run directly by Node (no build). `cli.ts` is the entry point, `server.ts` the HTTP API.
- `src/migrations/` SQL migrations, applied in order and recorded in `PRAGMA user_version`.
- `web/` the UI: vanilla JS modules, CSS, i18n strings in `web/i18n/`.
- `schema/entry.schema.json` the input of `devlog add`. `seed/aliases.toml` generic technology aliases.
- `skills/` the agent skills installed by `devlog skills install` (`src/skills.ts`; the `AGENTS` table lists
  every known agent: adding one is one row).

## Rules

- Keep runtime dependencies at zero unless there is no reasonable alternative.
- TypeScript must stay erasable (Node type stripping): no `enum`, `namespace`, parameter properties; `.ts` extensions in imports.
- Migrations are forward-only. Add `000N_description.sql`; never change one that has been released. devlog backs up the database before applying them.
- Every database write goes through the same functions as the CLI; the web API reuses them.
- Tests create files only in `tempDir()` folders (`tests/helpers.ts`) or clean up with `t.after`; CI fails if a run leaves a `devlog-*` folder in the temp dir.
- Tests use invented data only. Never commit a database, a real config, or anything from a client repository.

## Manual macOS check before a release

CI runs on Ubuntu only. Before merging a release pull request, check on a Mac (Node 22.16+, gh logged
in, Tailscale running; the app's bundled CLI is enough, `tailscale` does not need to be on PATH):

1. `git clone https://github.com/WillyWilliam00/devlog && cd devlog` (or `git checkout` the release branch in an existing clone).
2. `./devlog doctor` reports Node, gh, Tailscale and the agent as ok.
3. `./devlog start` prints the Tailscale URLs; the setup page opens from another device on the tailnet.
   With Tailscale stopped (or `--local`) it prints `http://localhost:8790/` and the page opens on the Mac only.
4. Walk the wizard: account, "Find my repos", branches, install skills (also links `~/.local/bin/devlog`),
   history; the last step lists the Tailscale addresses.
5. Ctrl+C in the `./devlog start` terminal prints "stopping devlog…", returns to the prompt with exit code 0,
   and the page no longer loads; `./devlog start` again brings it back with the same data.
6. Optionally `./devlog demo && ./devlog start --demo --port 8791` for a quick look at the UI in Safari.

## Commit messages and releases

Use [Conventional Commits](https://www.conventionalcommits.org/):

- `feat: …` a new feature (minor version bump; before 1.0 also minor)
- `fix: …` a bug fix (patch)
- `docs: …`, `chore: …`, `test: …`, `refactor: …`, `ci: …` no release on their own
- `feat!: …` or a `BREAKING CHANGE:` footer for breaking changes

On every push to `main`, [release-please](https://github.com/googleapis/release-please) keeps a release
pull request up to date: it bumps the version in `package.json` (the single source of truth) and
updates `CHANGELOG.md`. Merging that pull request tags `vX.Y.Z` and publishes the GitHub Release.
Users get it with `devlog update`. There is no npm publishing.
