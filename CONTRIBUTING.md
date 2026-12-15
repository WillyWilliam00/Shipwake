# Contributing

## Setup

```sh
git clone https://github.com/WillyWilliam00/devlog && cd devlog
npm ci                 # dev tools only: TypeScript and Node types
npm test               # node:test
npm run typecheck      # tsc --noEmit
./devlog demo && ./devlog start --demo --port 8791   # try the UI with invented data
```

Requirements: Node.js 22.16 or newer (`node:sqlite` with FTS5, type stripping).

## Layout

- `src/` TypeScript run directly by Node (no build). `cli.ts` is the entry point, `server.ts` the HTTP API.
- `src/migrations/` SQL migrations, applied in order and recorded in `PRAGMA user_version`.
- `web/` the UI: vanilla JS modules, CSS, i18n strings in `web/i18n/`.
- `schema/entry.schema.json` the input of `devlog add`. `seed/aliases.toml` generic technology aliases.
- `skills/` the agent skills installed by `devlog skills install`.

## Rules

- Keep runtime dependencies at zero unless there is no reasonable alternative.
- TypeScript must stay erasable (Node type stripping): no `enum`, `namespace`, parameter properties; `.ts` extensions in imports.
- Migrations are forward-only. Add `000N_description.sql`; never change one that has been released. devlog backs up the database before applying them.
- Every database write goes through the same functions as the CLI; the web API reuses them.
- Tests use invented data only. Never commit a database, a real config, or anything from a client repository.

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
