# Design decisions

Why Shipwake is built the way it is. Change these deliberately.

## The rewrite (done)

Shipwake was rewritten from scratch on a modern stack, one pull request per phase, merged in order:

0. the new structure, every library installed and configured, the agent skills and rules, CI; no features;
1. backend: Drizzle schema on node:sqlite, services, Hono API with Zod, the CLI commands, the product skills;
2. frontend: the web UI rewritten in React with the same features as today;
3. distribution in the Uptime Kuma style (below);
4. removal of the old code, README and docs rewritten.

The rewrite is complete: phase 4 removed the old implementation (`src/`, `web/`, `tests/` and the `./shipwake` launcher),
which until then stayed untouched and tested by CI as the reference for features. The phase sections below are kept as
the record of what each phase decided. The sections after "The rewrite" are the product decisions, valid for the new
code unless marked as history: where one talks about zero dependencies, no build step, vanilla JS or a git clone, it
describes the old implementation, and the rewrite replaced that choice on purpose, as recorded here.

### No backward compatibility

Nobody uses Shipwake yet. The rewrite keeps no compatibility with 0.x databases, configs or installs: no migration from
the old schema (the Drizzle migrations start from an empty database), no config conversion, no upgrade path from a
0.x clone. This keeps the new code free of legacy branches; the old migrations and the 0.2.0 upgrade notes are history.

### Layout: npm workspaces

```
frontend/  @shipwake/frontend  React app (Vite): routes/, features/<area>/, components/ui (shadcn), components/, lib/
backend/   @shipwake/backend   Node server + CLI: cli/commands/, server/ (Hono, routes/), db/, services/, github/, system/
shared/    @shipwake/shared    Zod schemas and types used by both
skills/                      product skills (shipwake-record, shipwake-recall)
```

Three workspaces, not one package, so that the boundaries are checkable: the frontend may import `@shipwake/shared` and
only `import type` from `@shipwake/backend` (for `AppType`), the backend never imports the frontend, and shared depends
on nothing of ours. ESLint enforces these. Workspaces import each other's TypeScript sources directly (`exports`
points at `src/index.ts`): no build step between them. The backend layers routes -> services -> db, and the CLI calls
the same services. The per-workspace rules are in `frontend/AGENTS.md` and `backend/AGENTS.md`.

### Stack

Versions installed in phase 0 (caret ranges in package.json unless noted; Dependabot keeps them current):

- **Frontend**: React 19.3 and React DOM; Vite 8.4 with `@vitejs/plugin-react` 6.3; React Compiler 1.0
  (`babel-plugin-react-compiler`) through `@rolldown/plugin-babel` 0.3 and `@babel/core` 7.29, which plugin-react 6
  requires for the Babel compiler (its Rust compiler option is still experimental); Tailwind CSS 4.3 with
  `@tailwindcss/vite`; shadcn/ui (CLI 4.24, style `radix-nova`, Radix primitives, lucide-react 1.92), with Button,
  Dialog, Table, Sonner and Command added; TanStack Query 5.108, Router 1.171 with `@tanstack/router-plugin`
  (file routes, automatic code splitting), Table 9.3, Form 1.33, Query and Router devtools (development only, lazy);
  `hono` 5.0 for the typed `hc` client.
- **Backend**: Hono 5.0, `@hono/node-server` 2.1, `@hono/zod-validator` 0.9, Zod 4.6, Drizzle ORM and drizzle-kit
  `1.0.0-rc.6` (exact, below), tsdown 0.23 (phase 3).
- **Shared**: Zod 4.6.
- **Tests**: Vitest 5.1 in both workspaces; Testing Library (React 16.3, user-event 14.6, jest-dom 8.0); happy-dom 21
  as the DOM; msw 3.0; Playwright 1.66 as a dependency and config only (browsers and e2e tests in phase 2).
- **Quality**: ESLint 10 (flat config) with typescript-eslint 8.76 (type-aware rules), `eslint-plugin-react-hooks` 7.1
  (recommended, including the React Compiler rules), `@tanstack/eslint-plugin-query` and `@tanstack/eslint-plugin-router`;
  Prettier 3.10 with `prettier-plugin-tailwindcss`; knip 6.56; jscpd 5.4; commitlint 21 (config-conventional);
  lefthook 2.3.
- **TypeScript 6.0**, not 7: typescript-eslint supports `>=4.8.4 <6.1.0`. Move to 7 when typescript-eslint does.

Deliberately absent: Redux, Zustand, axios, lodash, moment, Next.js, TanStack Start, Storybook. Server state lives in
TanStack Query, the URL in the router, local state in React.

Smaller choices made while installing:

- **happy-dom, not jsdom**: jsdom 31 requires Node `^22.22.2`, above the 22.16 floor CI tests; happy-dom supports it.
- **Dependencies shadcn adds**: `radix-ui`, `class-variance-authority`, `cn` (shadcn's own replacement for
  clsx + tailwind-merge), `tw-animate-css`, `@fontsource-variable/geist` (the preset's font, bundled, no CDN),
  `next-themes` (used by shadcn's Sonner wrapper for the light/dark theme; a small React library that works outside
  Next.js) and `cmdk` (Command). They come with the components and are kept as shadcn writes them.
- **Markdown**: `react-markdown` 10.1 renders task and learning bodies through one component
  (`frontend/src/components/markdown.tsx`), without raw HTML. Code is highlighted by Shiki 4.6 through
  `@shikijs/rehype`'s core plugin with a single highlighter that uses Shiki's JavaScript regex engine (no 600 KB
  Oniguruma WASM, which also failed under happy-dom) and starts with no language: each language is imported, as its
  own chunk, the first time a code block uses it (`lazy: true`), unknown ones fall back to plain text.
- **Command palette**: shadcn's Command (cmdk) for Ctrl+K / ⌘K, added now so phase 2 only composes it.
- **TanStack Intent** 0.5 is a root dev dependency: the block it writes into AGENTS.md runs the repository's own
  `intent` and tells agents not to download one.
- **Node types in the frontend tsconfig**: `import type { AppType }` makes tsc read backend files that import `node:*`;
  ESLint still forbids `node:*` imports and Node globals in `frontend/src`.

### Drizzle 1.0 release candidate on node:sqlite, pinned

The database stays SQLite in one file through `node:sqlite` (built into Node, FTS5 since 22.16): no native modules, no
better-sqlite3, nothing to compile on install. Drizzle's `node:sqlite` driver (`drizzle-orm/node-sqlite`) exists only
in 1.0; the stable 0.45 line lacks it. So drizzle-orm and drizzle-kit are pinned to the exact latest release candidate,
`1.0.0-rc.6`, with no `^` or `~`: a prerelease range would float to whatever the next RC breaks. Dependabot proposes newer
versions, prereleases included, because the current one is a prerelease; drizzle-orm and drizzle-kit form their own
Dependabot group, so each new RC and the final 1.0 arrive as one pull request that moves both together, apart from the
routine minor and patch group. Tables are declared in the Drizzle schema; FTS5 virtual tables and their triggers, which Drizzle
cannot express, go in a custom drizzle-kit migration. Raw `sql` is allowed only for FTS5 and fragments inside Drizzle
queries, always with a declared result type.

### Distribution in the Uptime Kuma style (phase 3)

Users never clone the repository: each GitHub Release carries one platform-independent archive with everything Shipwake
needs to run, and install.sh installs it. Node 22.16+ is the only requirement (`node:sqlite` is inside Node). Developers
clone and run the sources. What was built is in "Phase 3: installed from a release bundle" below.

### Dev skills are separate from product skills

The agents that build Shipwake get project-level development skills: shadcn's official skill and Vercel's
`vercel-react-best-practices`, installed with `npx skills add … -p` into `.agents/skills/` (read by Codex and the other
agents that use the shared folder) and linked from `.claude/skills/` (Claude Code), pinned in `skills-lock.json`; and
the skills shipped inside installed packages (TanStack, drizzle-kit, tsdown) through TanStack Intent, allowed by
`intent.skills` in package.json. Product skills (`skills/shipwake-*`) are what `shipwake skills install` puts in a user's
home. The two never mix: the installer installs only the product skill names it lists, `.gitattributes` keeps the dev
skills out of source archives, and the phase 3 asset contains only product skills.

### Rules enforced by code: guards and hooks

The safety rules of AGENTS.md (no customer data in a public repository, accounts and merges are the human's, the
database is written only through the CLI, generated files and the old code are not edited) are enforced by code, not
only by prose. What each hook does is described in CONTRIBUTING.md ("Guards and hooks"); the choices behind them:

- **TypeScript run by Node's type stripping**, like the rest of the repository, with no new runtime: the agent hooks
  in `scripts/agent-hooks/` (entry points, rules in `lib/`), the git and CI checks in `scripts/`. The decisions are
  pure functions with Vitest tests (allowed and blocked examples for every rule); the entry points only read input and
  call them. They import nothing but Node built-ins, so they start in well under a second. `vitest` is a root
  devDependency (the same version as the workspaces) with a root `vitest.config.ts` for these tests
  (`npm run test:tooling`, part of `npm test`, CI's vitest job and pre-push), linted, type-checked (root tsconfig)
  and covered by knip and jscpd like the other scripts.
- **One implementation, one adapter per agent.** The hooks do not depend on the agent that runs them: each reads a
  neutral input (working directory, command, touched files, whether stop already continued) and returns allow, deny,
  feedback or context. `scripts/agent-hooks/lib/harness.ts` turns each agent's JSON into that input and the outcome
  into the agent's answer, with tests on sample payloads for every event; the agent's config passes its name
  (`guard-bash.ts claude|codex`). Claude Code runs them from `.claude/settings.json`; Codex from `.codex/hooks.json`,
  which uses the same events and the same exit-code protocol. Codex edits files through `apply_patch`, so the adapter
  reads the touched paths from the patch (guard-paths checks every added, updated, deleted and moved-to file; the
  formatter runs on the files the patch keeps). Codex resolves the scripts from `git rev-parse --show-toplevel`,
  because it can start in a subdirectory, and it asks to review and trust new or changed project hooks (`/hooks`)
  before running them. `.codex/` is kept out of source archives like `.claude/`.
- **Cursor** runs the same scripts from `.cursor/hooks.json` (`version: 1`, camelCase events), with differences
  the adapter absorbs: `beforeShellExecution` (guard-bash) and `preToolUse` on `Write|Delete` (guard-paths) must
  always answer with JSON (`permission: allow|deny`, with `user_message` and `agent_message`), and both set
  `failClosed`, so a crashing guard blocks instead of letting the action through (Claude Code and Codex fail open);
  `stop` cannot block, so a failing check continues the agent with a `followup_message`, at most once (`loop_limit`
  1, and `loop_count` plays the part of `stop_hook_active`); `sessionStart` adds the denylist notice through
  `additional_context`. What Cursor cannot do: `afterFileEdit` has no way to send a message to the agent, so it
  only formats and fixes; the same hook also runs on `postToolUse` for `Write`, whose `additional_context` brings the
  remaining ESLint errors back, but Cursor does not document the file field of the Write tool's input, so the
  adapter tries `file_path`, `path` and `target_file`, and when none is there only the stop check and the git hooks
  catch lint errors. `sessionStart` is fire-and-forget. `.cursor/` is kept out of source archives too.
- **A safety net, not a sandbox.** guard-bash reads commands with a small shell tokenizer (quotes, pipelines, `$(…)`,
  heredocs, `bash -c`, `sudo`, `env`, `npx`, npm scripts): a command assembled at run time (variables, a script
  written to a file and run, `eval` of fetched text, aliases) can get past it, and guard-paths sees only the file
  tools, not `sed -i` or `>` in Bash. An unknown path in `rm -r` (a variable) is refused rather than guessed. When a
  hook itself crashes it lets the tool call through and shows the error to the human (exit 1): a broken guard must not
  stop all work, and the tests keep the guards working. Git hooks and CI are the layers every agent and human goes
  through; the agent hooks cover only the agents configured for them.
- **guard-bash** also refuses, beyond the list it was asked for: `gh secret|variable set|delete` and
  `tailscale switch` (settings and accounts, like the rest), skipping or disabling the git hooks (`--no-verify`,
  `git commit -n`, `LEFTHOOK=0`, `core.hooksPath`, `lefthook uninstall`), and any command naming the denylist file
  (printing it would put the client names in the agent's transcript). `--force-with-lease` stays allowed on any branch
  but main, because agents amend their own PR branches. `drizzle-kit push` is refused, directly or through an npm
  script, because it diffs the live database and would drop the FTS5 virtual tables and their shadow tables, which the
  Drizzle schema does not describe.
- **guard-paths** protects shadcn components,
  generated files (route tree, entry JSON schema, migrations, package-lock.json), databases, `.env*`, `config.toml`,
  `.git/`, the user's Shipwake config and data (XDG folders), the installed Shipwake skills, the denylist and
  `.claude/settings.local.json`, which is the human's override and the way they turn off a rule that is wrong. The
  messages name the right way (generator, CLI, `npx shadcn add`).
- **The customer denylist stays local** (owner's decision). It lives only in the clone's common git folder,
  `$(git rev-parse --git-common-dir)/shipwake-denylist.txt`: every worktree of a clone sees the same file, and git never
  commits it. There is no repository secret and no environment variable for it: a CI secret would be one more copy of
  the client list, and the scan that matters runs before the commit exists. CI's `leaks` job scans only for secrets,
  in the pull request's diff, its commit messages, its title and its body; it lives in its own workflow so that editing
  the title or body scans them again without re-running CI. Its runs are never cancelled: a push and a description
  edit seconds apart would otherwise leave a cancelled required check that blocks the merge, and a run takes about 15
  seconds. Developers are told when the file is missing, without
  being blocked: by the pre-commit scan (at most once a day per clone), by a SessionStart hook that tells the agent to
  tell the human (agents never create or fill the list: they do not know the clients), and by a line after
  `npm install`.
- **Format and lint on edit, check before stop.** The PostToolUse hook formats and lints only the edited file (about a
  second) and returns remaining ESLint errors, so they are fixed while the context is fresh; it also catches a stale
  `schema/entry.schema.json` and reminds of migrations. The typecheck and `vitest related` run once, in the Stop hook,
  only for the workspaces the branch touched (a shared change checks all three, a backend change the frontend too,
  for `AppType`), and a passing run is remembered by a hash of the changed files so an unchanged worktree is not
  checked twice. It honours `stop_hook_active`, so it never loops.
- **guard-paths protected the old code** (`src/`, `web/`, `tests/`) during the rewrite, so that the reference for
  features stayed as it was; phase 4 removed that rule together with the code.
- **Git hooks that run.** lefthook installs into the clone's common `.git/hooks`, so every worktree runs them with its
  own `lefthook.yml` and `node_modules`; `assert_lefthook_installed` makes a hook fail rather than silently pass in a
  worktree without `npm ci`. pre-push refuses pushes to main and runs the dependency check, the typecheck and Vitest.
- **New libraries are recorded.** `scripts/check-deps-recorded.ts` (pre-push and CI) fails when a change adds or
  removes a package name in any package.json without touching this file. Version bumps keep the same names, so
  Dependabot's pull requests pass.
- **commitlint ignores Dependabot's commits**, recognised by the `Signed-off-by: dependabot[bot]` trailer it adds.
  Its bodies have long links and a YAML footer over the line-length limits; ignoring those commits is narrower than
  relaxing the body and footer rules for everyone. A human could add that trailer to skip commitlint; review sees it.

### Development servers and checks

`npm run dev` runs the backend with `node --watch` (type stripping, API on 8792) and Vite on 8793 with a proxy for
`/api`. Vite binds all interfaces and allows `.ts.net` and the machine's hostname, read at runtime with
`os.hostname()`, so no personal hostname is committed. 8790 stays free for an installed Shipwake. Lint, knip and jscpd
cover the workspaces and `scripts/`. Git hooks (lefthook) format and lint staged files,
type-check and run commitlint; `package.json` allows lefthook's install script (npm 11 blocks dependency install
scripts by default), and lefthook skips installing when `CI` is set. CI runs lint, typecheck, Vitest on Node 22.16, 22
and lts/*, knip, jscpd, the frontend build, Playwright (`e2e`), the install test (`install`), commitlint on the pull
request's commits and, in its own workflow, the leak scan (`leaks`). Until phase 4 it also ran the old implementation's
`test` job on the same three Node versions.

### Node

The engines floor stays at Node 22.16 (`node:sqlite` with FTS5, type stripping). Some development tools ask for more
(tsdown `^22.18`, jsdom `^22.22.2`, avoided); they run in CI on `lts/*`, and only tools the runtime does not need may
raise the floor for developers.

### Phase 1: the backend on the new stack

`@shipwake/backend` does what the old CLI and server do; `./shipwake` keeps running the old code until phase 3, and the
new CLI runs from the sources with `npm run shipwake -- <command>`. Both development entry points (`npm run shipwake`,
`npm run dev`) default `SHIPWAKE_CONFIG` and `SHIPWAKE_DB` to `<repo>/.dev/` (git-ignored), so working on Shipwake never
touches the config or database of a Shipwake installed on the same machine; a new development database for
`npm run dev` starts with the demo data. The development server answers any Host header: it listens on 127.0.0.1
only, behind Vite's proxy, which forwards the browser's Host.

- **Libraries added**: `commander` with `@commander-js/extra-typings` (typed options and arguments, subcommands,
  help) replaces `node:util` parseArgs; `smol-toml` replaces the hand-written TOML subset reader for the config and
  `seed/aliases.toml`. Nothing else.
- **Database**: every table is in `backend/src/db/schema.ts`; one generated initial migration and one custom one
  with the FTS5 tables and their triggers. Drizzle has no column collation, so repository and technology names use a
  small `customType` whose SQL type is `text COLLATE NOCASE`. Drizzle's migrator records migrations in
  `__drizzle_migrations` (no more `user_version`); before it applies pending migrations to a database that already
  ran some, the file is copied next to itself (`shipwake.db.bak-<n>-<time>`, `VACUUM INTO`). The node-sqlite driver
  reads integers of builder queries as BigInt and only columns convert them back, so every `sql<number>` field
  carries `.mapWith(Number)`.
- **One entry schema**: the Zod `entrySchema` in `@shipwake/shared` validates `shipwake add`, the edit commands and the
  API; `schema/entry.schema.json` (for agents) is generated from it with `z.toJSONSchema` (`shipwake schema` prints the
  same) and a test fails when the file is stale. Validation messages keep the old `$.path: message` form.
- **Layering**: routes and commands call `services/`; only `services/` and `db/` touch the database. The GitHub side
  of collecting (gh wrapper, search discovery) is in `github/`, the queueing in `services/collect.ts`. gh output is
  parsed with small Zod schemas instead of `any`.
- **API, redesigned for the React UI** (everything under `/api`, Zod-validated, typed for `hc` through
  `AppType`). Readers: `GET me`, `stats`, `tasks/recent?weeks&before` (the old home), `tasks/:id`,
  `search?q&tech&limit`, `technologies?new`, `technologies/:id?year`, `technologies/:id/sources`, and later
  `profile?from&to` and `technologies/:id/usage?from&to` (see "Your profile" below). Owner only:
  `PATCH tasks/:id` (new: the CLI's task edit), `PATCH|DELETE learnings/:id`, `POST technologies/:id/review|merge`,
  `DELETE technologies/:id` (new: delete an unused one), `GET|POST technologies/ignored`,
  `DELETE technologies/ignored/:name`, `GET repos`, `POST repos/:owner/:name/approve|exclude`, `GET|POST collect`,
  `GET setup`, `POST setup/discover`, `GET|PATCH config`, `GET skills` (new), `POST skills/install`, `GET update`.
  Technologies are addressed by id instead of by name in a body; lists in `PATCH` bodies (`keywords`,
  `technologies`) replace the current ones, as the learning editor did. `POST /api/link` is gone with `shipwake link`
  (phase 3); the setup page still reports the link.
- **One error shape**: `{ "error": { "code", "message", "details"? } }` with codes `invalid` (400), `forbidden`
  (403), `not_found` (404), `conflict` (409), `too_large` (413), `unsupported_media_type` (415), `unknown_host`
  (421), `internal` (500), `upstream` (502). Unknown technologies, tasks, learnings and repositories are 404 now
  (were 400).
- **CSRF rule for bodyless writes**: a write still needs a same-origin `Origin` (when the browser sends one, and
  `null` is refused), but only a write that has a body or a `Content-Type` must be JSON: `POST
…/approve` or `skills/install` need no body. HTML forms always send a non-JSON `Content-Type`, so they stay
  refused, and cross-site `fetch` writes carry an `Origin`.
- **CLI, same names, options and output**, with a few changes: `tech` without a subcommand lists; help and option
  errors come from commander (exit 2 as before); an unknown task, learning, technology or repository exits 1 (not
  found) where some commands exited 2, while invalid input still exits 2; `shipwake init` rejects an unknown
  `--others`/`--network` value up front; the config is validated when saved. `start`, `update` and `link` stay in the
  old code until phase 3; `shipwake serve` runs the new server.

- **Live progress by adaptive polling, not Server-Sent Events**: `GET /api/activity` (readers too) returns the queue
  progress (counts, last recorded task, time left from the pace of the latest recordings, kept in
  `sources.recorded_at`), the latest collection (written to `collect_runs` by the collect service as it runs, so one
  started from the CLI shows too), a counter per area (tasks, techs, learnings, repos, queue, collect) that triggers
  bump on every write (custom migration), and `active`: true while a collection runs or something was recorded in the
  last 60 seconds. A running collection counts only while it wrote progress (`collect_runs.updated_at`) in the last
  2 minutes, so one whose process was killed does not keep the UI polling forever; the next collection marks it
  interrupted. The web UI (phase 2) polls it every second while `active`, every 15 seconds otherwise and on window
  focus, and invalidates only the queries of the areas whose counter changed. Chosen over Server-Sent Events before
  phase 1 was merged: polling is simpler (no long-lived connections, listeners, heartbeats or `PRAGMA data_version` poller to
  manage) and Shipwake has one local user, for whom a few small queries a second cost nothing.

### Phase 2: the web UI in React

`@shipwake/frontend` does what the old `web/` does, on the typed API of phase 1; the server of phase 1 serves its build
(`frontend/dist`, SPA fallback). Choices made on the way:

- **Live progress** follows the polling decision above: one `activity` query in the root layout (1 s while `active`,
  15 s otherwise, refetch on focus, paused in background tabs). Its query function compares the change counters with the
  previous answer and invalidates only the query-key roots of the areas that moved (`features/activity/use-activity.ts`
  holds the map). Under the header it shows the queue (done of total, time left from `eta_seconds`, the tasks recorded
  while the page is open: the API reports only the latest, the UI remembers the ones it saw) and a running collection.
- **Light and dark from the system preference in CSS only**: the shadcn `dark` variant is `@media
(prefers-color-scheme: dark)` instead of a `.dark` class, so there is no theme script (the CSP allows no inline
  script) and no flash; Sonner follows the system too. There is no theme toggle, as in the old UI.
- **Owner actions are optimistic** (keep, merge, "Not a technology", approve/exclude, learning delete, undo), with
  rollback and a toast on error; edits of a task or learning stay in their dialog until the server accepts them, since
  a refused edit needs the message next to the fields.
- **New against the old UI**: the owner can edit a task (text, keywords, technologies; the API's `PATCH tasks/:id`);
  the task page lists related tasks; the technologies table sorts by any column and filters by kind and by name or
  alias, with the view in the address; Settings has the update-check switch; the command palette (Ctrl+K / ⌘K) searches
  tasks, learnings and technologies and runs actions (go to…, technologies to review, collect for the owner). The
  collection is followed through `/api/activity` rather than the old `collect/status` polling.
- **Zod is a frontend dependency** (same range as shared): route search params are validated with Zod schemas in the
  routes, and the edit forms extend the field rules of `@shipwake/shared` (keywords typed as a comma-separated line).
- **Tests on three levels**: component tests with msw, integration tests that run the real Hono app in the test's
  process (the backend exports `@shipwake/backend/testing` for them only: a temporary demo database and `app.request` as
  hc's fetch), and Playwright on the built UI served by the real server (`shipwake --demo serve` on a fresh demo
  database in `.dev/e2e/`, port 8794), Chromium only, at desktop and 375 px (pages are also checked at 320 px).
- **Entry chunk**: React DOM, the router, TanStack Query and Zod make about 200 kB gzipped; pages, Markdown/Shiki and
  each Shiki language are separate chunks. The chunk-size warning limit is raised to 700 kB rather than splitting
  vendors that every page needs.

### Phase 3: installed from a release bundle

- **The bundle.** `npm run bundle` (`scripts/bundle.ts`, what CI runs) builds the frontend, bundles the CLI and server
  with tsdown (`backend/tsdown.config.ts`: one ESM file `lib/cli.mjs`, every npm dependency inlined, only Node
  built-ins imported; `deps.onlyImport: []` fails the build otherwise) and packs `shipwake-<version>.tar.gz` with one top
  folder: `bin/shipwake` (POSIX sh launcher), `lib/` (`cli.mjs`, `demo-data.json`), `frontend/dist`, `migrations/`
  (Drizzle 1.0 keeps one folder per migration with its `migration.sql` and no journal; the snapshots are drizzle-kit's
  only and stay out), `seed/aliases.toml`, `schema/entry.schema.json`, the product skills `skills/shipwake-*` (never dev
  skills), LICENSE, a short README and VERSION. About 2.4 MB. `SHA256SUMS` covers the archive and install.sh, which
  ride along as separate assets.
- **Finding assets.** `backend/src/system/paths.ts` decides once: a folder with `VERSION` and `bin/shipwake` above the
  running module is a bundle, anything else is a development build (the sources of a clone, `npm run shipwake`). Every
  asset path, the version (VERSION or package.json) and the CLI entry the server spawns for collections come from
  there; nothing assumes a git checkout. `--version`, `doctor` and the footer say `X.Y.Z (release)` or
  `X.Y.Z (development build)`; the config's `channel` is gone, since how Shipwake runs now tells.
- **Node flags.** `node:sqlite` needs no flag from Node 22.13 (it is unflagged on every version Shipwake supports) but
  still prints an ExperimentalWarning on some, so the launcher runs `node --disable-warning=ExperimentalWarning`. The
  bundle is plain JavaScript, so type stripping is not involved. The launcher checks Node >= 22.16 before anything else
  and says how to get it. CI builds on `lts/*` (tsdown needs 22.18) and runs the bundle on 22.16.
- **Release workflow.** In `release-please.yml`, an `assets` job runs when release-please reports `release_created`:
  it checks out the tag, checks that it matches package.json's version, builds the bundle, smoke-tests it on Node 22.16
  (`sha256sum --check`, extract, `--version`, demo database, `serve`, `/api/health` and the index page), attests the
  archive with `actions/attest-build-provenance` (SLSA provenance signed through Sigstore, stored by GitHub) and
  uploads the archive, SHA256SUMS and install.sh with `gh release upload --clobber` (so a re-run replaces them). Only
  that job has `contents: write`, `id-token: write` and `attestations: write`; the workflow default is read-only. Tags
  and releases are never made by hand.
- **Attestations, not signatures of our own.** `gh attestation verify shipwake-X.Y.Z.tar.gz --repo
WillyWilliam00/Shipwake` proves the archive came from this repository's workflow, with no key for us to keep. The
  checksum guards the download; the attestation guards the source. install.sh and `shipwake update` check the
  attestation whenever gh is installed and logged in (and refuse when it does not verify), and say it was skipped
  otherwise, since requiring gh would make gh a requirement of installing.
- **install.sh** is POSIX sh for Linux and macOS, shellcheck-clean, idempotent, no sudo. It finds the release from
  `SHA256SUMS` itself (`releases/latest/download/SHA256SUMS` names the archive and so the version; `--version`
  uses `releases/download/vX.Y.Z/`), so it needs no API call and no JSON parsing. Downloads use curl or wget, checksums
  `sha256sum` or `shasum -a 256` (macOS), extraction `tar -xzf` (GNU and BSD). The `app/current` and `app/previous`
  links are switched by renaming a new link over the old one with Node (`fs.renameSync`, i.e. rename(2)), because
  `mv` cannot do it portably (GNU needs `-T`; BSD `mv` follows a link to a directory) and `ln -sfn` / `ln -sfh` remove
  and recreate. `--prefix DIR` installs into `DIR/share/shipwake/app` and `DIR/bin` (default `~/.local`); the path of
  the link it made is kept in `app/bin-link` for uninstall. A `shipwake` that is not a link is never overwritten. When
  stdin is a pipe (`curl … | sh`) it asks through `/dev/tty` if there is one, and not at all otherwise or with
  `--yes`. `SHIPWAKE_DOWNLOAD_URL` replaces the GitHub Releases URL for tests.
- **Update and rollback.** `shipwake update` lists releases from the GitHub API (through gh when it is logged in, else
  the public API without a token; `SHIPWAKE_RELEASES_API` for tests), downloads the latest archive and SHA256SUMS with
  `fetch`, verifies exactly like install.sh, extracts beside the current version, makes the old one `previous`, removes
  older ones and switches `current`. The running process keeps its own files (the launcher resolves the real path),
  so the new version takes over at the next `shipwake start`, which backs up the database before migrating. Skills that
  Shipwake installed are refreshed by the new version's own `skills install`. `--rollback` swaps `current` and
  `previous`; the database keeps migrations a newer version applied (they are forward-only), and the backup made
  before them is next to it. The web footer's notice uses the same release list, cached a day. `update` and
  `uninstall` refuse in a development build and say to use git; a copy not installed by install.sh (extracted by hand,
  or by mise) is left to whoever installed it.
- **Uninstall** removes Shipwake's skills (only folders with the `.shipwake-version` marker or links to them), the
  `shipwake` link (only if it points into the app folder) and the app folder. `--purge` also deletes
  `~/.local/share/shipwake` and `~/.config/shipwake`, after typing "purge" at a terminal, or with `--yes`; without a
  terminal and without `--yes` it refuses (exit 2).
- **`shipwake start` moved to the new CLI** without the old git logic (no switching a clone to a tag, no `--dev`);
  `shipwake link` is gone, install.sh links instead.
- **mise.** mise's `github:` backend scores release assets: an archive gets +10, a name starting with the repository's
  +20, checksum files a penalty, and an asset that names no OS or architecture loses nothing; it strips the single top
  folder and puts `bin/` on PATH, and it verifies the checksum file and the attestation itself. So
  `mise use -g github:WillyWilliam00/Shipwake` works with no special naming or options (checked against mise's
  `src/backend/asset_matcher.rs` and its github backend docs); such a copy updates with `mise upgrade`.
- **Tests.** Vitest covers version comparison, the release list, checksum mismatches, attestation results, extract,
  switch, prune, rollback and removal (mocked `fetch` and gh, real tar in temporary folders). `npm run test:install`
  (`scripts/test-install.sh`, CI's `install` job on Node 22.16) builds the bundle and a fake 0.0.1, serves them from a
  local folder laid out like GitHub Releases with a fake releases API, and in a temporary HOME runs install.sh (a bad
  checksum is refused), `shipwake start` with `/api/health` and the index page, `update --check`, `update`, two
  rollbacks, install.sh piped from curl, `uninstall` (data kept) and `uninstall --purge`. CI stays Ubuntu only: macOS
  is checked by hand before a release (CONTRIBUTING.md).

### Phase 4: the old implementation removed

- **Removed**: `src/`, `web/`, `tests/`, the `./shipwake` launcher, the legacy `test` CI job (`test (22.16)`, `test (22)`,
  `test (lts/*)`), the `test:legacy` and `typecheck:legacy` scripts (the root tsconfig now type-checks only the tooling:
  `typecheck:tooling`), their exclusions in ESLint, knip and Prettier, and guard-paths' rule for those folders.
- **Release channel leftovers removed**: `channel` in the example config and the `not-at-tag` update reason (with
  `at_tag` and its footer message) could no longer happen with a bundle install. The version info keeps `release` or
  `dev`, which says how Shipwake runs (a bundle or the sources), not what it follows.
- **Version comparison stays without `semver`** (owner's decision): versions are plain `X.Y.Z` tags, compared by a small
  function with its tests.
- **Docs for the bundle install**: README, `docs/agents/setup.md` (install with install.sh, never a clone) and
  `daily-update.md` (runs from any directory). The README screenshots are taken by Playwright from the demo data
  (`frontend/e2e/readme-screenshots.ts`, `npm run screenshots -w @shipwake/frontend`), so they can be regenerated when the
  UI changes. Prettier now formats the README, CONTRIBUTING.md, `docs/`, `examples/` and `seed/`;
  the changelog, the generated schema and the product skills stay excluded.

## Renamed from devlog to Shipwake before the first release (2026-12-17)

The project was called devlog until the rewrite was done; it was renamed to Shipwake before its first release.
Everything moved at once, with no backward compatibility (nobody used it yet, see "No backward compatibility"):
the command (`shipwake`), the packages (`@shipwake/*`), the user's folders (`~/.config/shipwake`,
`~/.local/share/shipwake`, `~/.local/bin/shipwake`), the `SHIPWAKE_*` environment variables, the product skills
(`shipwake-record`, `shipwake-recall`), the release assets (`shipwake-<version>.tar.gz`), the repository
(`WillyWilliam00/Shipwake`; GitHub redirects the old URLs) and the leak scan's denylist (`.git/shipwake-denylist.txt`).
There are no aliases for the old command and no migration of old folders.

- **Shipwake** in prose, in the UI and in the repository name (`WillyWilliam00/Shipwake`), **shipwake** for the
  command, packages, files and folders.
- `CHANGELOG.md` keeps its history under the old name (release-please owns it).
- The old name cannot come back: `scripts/old-name.test.ts` fails when `git grep -i` finds it in any tracked file but
  `CHANGELOG.md` and this file.

## "Your profile" is computed, never written

The profile page answers "what kind of developer am I, according to the work I actually did" from what is already
recorded: no new table, no score kept anywhere, nothing for the agent or the owner to fill in. Everything is a query
over a period (`from`/`to`, days included; without `from`, all time), readable by readers like the other pages:
`GET /api/profile` (totals, technologies, tasks per repository), `GET /api/technologies/:id/usage` (a
technology's first and last use, tasks per month, the technologies used with it), `GET /api/activity/heatmap` and
`GET /api/activity/days/:date` (below).

- **Work is dated by its sources**: the day (UTC, like every stored date) a PR was merged or a commit was made. A task
  counts in a period when one of its PRs or commits falls in it, so a ticket worked on in March and May counts in both
  months; sources without a date are left out. A learning counts by its own date. A PR closing two tickets is one PR
  and two tasks. Days are UTC rather than the viewer's time zone: a commit made just after midnight local time can land
  on the previous day, which is acceptable for a year-scale picture and keeps every query simple and indexable.
- **Trend** compares the number of tasks with those of the previous period of the same length: `new` when the
  technology was first used in this period, else `growing`, `steady` or `fading`. No thresholds or smoothing: with a
  handful of tasks per technology they would hide more than they show, and the counts are shown next to the label.
  Technologies used only in the previous period stay in the list (0 tasks, fading), since what faded is part of the
  picture. All time has no trend.
- **First and last use** are over all time (by tasks' sources and learnings), whatever the period, so "since 2023"
  stays true on a three-month view.
- **No "kind of work" (feature, bugfix, refactor, …)**: the owner decided to leave it out for now. Nothing in the data
  records it, and inferring it from titles, branch names or commit prefixes would be a guess presented as a fact (most
  PR titles are free prose). The profile shows the share of tasks by repository instead. If it comes back, it should
  be a field the record skill fills, not a heuristic.
- **Heatmap**: one cell per day like a contribution graph, counting either the tasks worked on that day or the PRs
  merged and commits made (`by=tasks|sources`), filtered by repository (the task's) and technology (tagged on the
  task); only days with work are sent, the client draws the empty ones. For all time the grid starts at the first
  recorded work whatever the filters, so switching a filter does not reshape it. Clicking a day reads
  `activity/days/:date`: that day's tasks with that day's PRs and commits. The grid is a small component of ours,
  not a chart library: a table of buttons with labels is what screen readers and keyboards need.
- **Speed**: every count starts from one Drizzle subquery over task-source links joined to their source and task,
  filtered by a text range on `sources.merged_at` (ISO dates compare as text), which a new index
  (`sources_merged_at`) serves. Technology counts go through the existing `task_tech` indexes. Measured on 3,000
  invented tasks over three years: about 11 ms for a profile, 5 ms for an all-time heatmap, under 1 ms for a day.
- **The page** (`/profile`, `features/profile`) keeps everything in the URL: the period (`period=30d|3m|12m|all`, or
  `from`/`to` for a custom range, which wins), the heatmap's metric and filters (`by`, `repo`, `tech`) and the selected
  `day`, so any view can be bookmarked or shared. Presets count back from today in UTC days, like the API. It is linked
  from the header and from Ctrl+K, for readers too. A technology's page gains an "Over time" section that follows its
  year filter (a year, or all time).
- **Charts**: shadcn's chart components, which add Recharts (3.8) as a dependency, the one new library of this
  feature; they load with the profile and technology pages, not the entry chunk. A chart only ever shows one series, in
  one blue (`--viz-1`), with values written at the end of the bars; the same numbers are always on the page as text or
  a table (the technology tables under the ranking, a visually hidden table under the tasks per month), so the charts
  are hidden from screen readers rather than described twice. Shares by repository are labelled progress bars, not a
  pie.
- **Heatmap colours**: a sequential blue ramp of four steps over the muted colour of empty days (`--heat-1..4` in
  `styles.css`), stepped separately for dark mode (low counts recede toward the dark background, high ones are the
  brightest), following the system preference in CSS like the rest of the UI. Levels are quarters of the busiest day.
  Colour is never the only signal: every cell is a button named with its date and count, the pointed or focused day is
  written under the grid, and the legend runs from "Less" to "More".
- **Demo data covers a year** (still invented): about sixty tasks across five repositories with technologies that come
  and go (jQuery, Webpack and Jenkins fading, Vitest and GitHub Actions growing), so the profile and screenshots look
  like real use.

## An agent extracts, the CLI writes

Reading a PR and deciding what was done, which technologies and what is worth remembering needs judgment:
an AI agent (Claude Code, Codex or another agent that reads skills) does it, guided by `skills/shipwake-record`. Writing needs consistency:
only the CLI writes, through one validated entry format (`schema/entry.schema.json`), in one transaction
per entry. The agent never touches SQL, so the schema can evolve without retraining anyone, and every
write path (CLI, web UI) shares the same code.

`shipwake add` takes one entry or an array of entries (recorded in order; the first invalid one stops the
run, the ones before it stay recorded), and the JSON Schema says so (0.5.1): its top level is a `oneOf`
of the entry and an array of entries, with the entry itself in `$defs.entry`. Up to 0.5.0 the schema
described a single object, so an agent that trusted it never batched, and one that batched anyway was
acting against the documented input. The Zod `entrySchema` stays the schema of one entry, used by `add`
for each item; only the published JSON Schema wraps it.

## One task per ticket; learnings separate

A ticket is the unit people remember ("the double discount bug"), and it often spans several PRs and
direct commits. Tasks are unique by `(repo, key)`, where `key` is the ticket or, without one, a stable
key derived from the earliest source, so re-running an extraction updates instead of duplicating.
Learnings are separate rows linked to the task: the reusable insight is what you search for a year
later on another project, and most tasks have none.

Technologies are what the owner wrote code for, configured or integrated in that change; a system that
was only mentioned, involved or the source of an error goes into keywords. Tagging every system a PR
names made technology pages list work the owner never did on them ("tasks with the tax service" showing
a try/catch), while keywords keep such tasks findable. When unsure, the skill prefers keywords: a missed
technology is one edit away, a wrong one pollutes the page and returns on the next extraction.

## One source, many tasks

A pull request can close several tickets. Tasks and sources are many-to-many (`task_sources`): such a PR
is recorded as one entry per ticket, each with the same source, so every ticket stays its own task and
search finds each one by its key. A source's queue state (pending, done, skipped) stays on the source.
`shipwake add` only ever adds links; it never moves a source from one task to another.

Up to 0.1.0 a source had a single task, so a PR with three tickets was often recorded as one task whose
ticket was "A-1 A-2 A-3". The 0.2.0 migration moves the existing links to `task_sources` but does not
split those tasks: splitting cannot be done without guessing (which part of the summary, the solution and
the learnings belongs to which ticket; whether "A-1 follow-up" is a list of keys at all), and a migration
that rewrites what the owner wrote cannot be reviewed. `shipwake doctor` lists such tasks instead, and
`shipwake task split ID` splits one explicitly: one task per key, linked to the same sources, each starting
with a copy of the text, keywords, technologies and learnings, to be refined with `shipwake task edit` and
`shipwake learning edit|delete`. A key that already has its own task keeps its own text and only gains the
links. Only ticket fields made of keys (`ABC-123`) separated by spaces, commas or semicolons are split.

## Corrections go through the CLI too

`shipwake add` matches a task's learnings by title, so re-running an extraction updates them; a wrong title
cannot be fixed that way, it would add a second learning. `shipwake learning edit` and `shipwake task edit`
change titles, text, keywords and technologies in place, and `shipwake learning delete` removes a learning;
the web UI offers the same for learnings to the owner. Full-text search follows through the triggers.
A technology left without tasks and learnings is listed by `shipwake tech review` as unused and deleted only
on request (`shipwake tech delete`, which refuses while it is still linked): an empty technology may be about
to be used again, and its aliases are worth keeping until the owner decides.

## "Not a technology" is remembered

Some names the agent tags are not technologies for the owner (an internal service that was only involved,
a team name). Removing one used to take an edit per task and learning plus `shipwake tech delete`, and the
next extraction created it again. `shipwake tech ignore NAME` (the "Not a technology" button on the review
card and the technology page) does it in one transaction: unlinks it from every task and learning,
deletes it, and stores its normalized name and aliases in `ignored_techs` (migration 0003). `shipwake add`
then drops those names, also as a parent or in a learning, and reports them in `ignored_technologies`:
not an error, because rejecting the whole entry over one tag would stop the agent's run for nothing. The
skill tells the agent not to re-add them under another spelling. Edits (`task edit --add-tech`, the
learning editor) refuse an ignored name with a message pointing to `shipwake tech unignore`, since there the
owner is choosing it explicitly. Unignoring restores the whole group of names but not the links removed,
which are gone with the technology; the next entry naming it creates it again. The ignore list is data,
not config: it is about this log's content, like aliases.

## "Where from?" shows the records, not a description

A technology the agent created can be a name the owner does not recognize when reviewing it ("Vaul"). Every
technology in the web UI (the review cards, the table of all technologies, the technology page) has a
"Where from?" button that opens a native modal `<dialog>` with the tasks and learnings tagged with it, each
with its pull requests and commits linked to GitHub; `shipwake tech show NAME` prints the same, and both read
`GET /api/tech/:id/sources`, which readers can use like the other read endpoints. The data is only what is
already recorded (`task_tech`, `learning_tech`, `task_sources`); a learning's sources are its task's. There
is deliberately no description of the technology or documentation link: the record skill would have to
write them, and the records that brought the name in already say what it was used for. The dialog is
loaded on open, one per page, and closes when a link inside it is followed.

## New repositories need approval

Search finds every repository the user touched, including ones they would not want in their log (a
client's repository, a one-off contribution). collect therefore still queues a never-seen repository's
sources, so nothing is lost, but marks the repository `pending-approval` in `repos`, and `shipwake queue`
does not hand those sources to the agent (they are counted as `awaiting_approval`). The owner keeps or
excludes it (`shipwake repos approve|exclude`, or the notice shown to the owner on every page and in
Settings › Repositories); the agent never decides, it tells the human. Excluding adds the repository to
the config's `exclude_repos` and marks its queued sources skipped with a note. The config stays the
source of truth for manual choices: `include_repos` are approved, `exclude_owners`/`exclude_repos` are
excluded, and removing an exclusion approves the repository again. The 0.2.0 migration approves every
repository with recorded tasks or with sources an agent already recorded or skipped; one with only queued
sources was never looked at, so it is asked about once.

## SQLite with FTS5, no server database

One file, nothing to operate, backups are a file copy. `node:sqlite` ships with Node (FTS5 needs
Node 22.16+), so there is no native dependency. External-content FTS5 tables (`tasks_fts`,
`learnings_fts`, tokenizer `unicode61 remove_diacritics 2`) are kept in sync by triggers, so no write
path can forget the index. WAL mode lets the web server read while the agent writes.

## Technologies are normalized through aliases

The same product has many names (SFCC, Demandware, B2C Commerce). Every name is reduced to an alias key
(lowercase, letters and digits only, `#` and `+` spelled out) that points to one canonical technology.
Every name not yet in the owner's log becomes a new technology flagged `is_new` for the owner to keep,
merge or mark "Not a technology"; merging moves the links and turns the old name into an alias, so it never
comes back as a duplicate. Search expands a technology in the query to all its names.

There is no built-in list of technologies (0.5.1). Up to 0.5.0 a bundled `seed/aliases.toml` created
well-known technologies as already reviewed, with generic aliases (SFCC, Demandware -> Salesforce Commerce
Cloud). That list could never be neutral: it reflected one developer's stack, decided canonical names for
everyone, and skipped the review of exactly the technologies the owner sees first. Shipwake is agnostic from
the start: no technology exists until an entry creates it, the first appearance of every name goes to review,
and aliases come only from the owner's own merges. The record skill reads `shipwake tech list` to reuse the
names already in the log.

## One name for technologies in JSON

Every `--json` output and API response calls a list of technologies `technologies`, like the entry
(`shipwake schema`) and `shipwake tech list --json`: a task (`shipwake show`, `GET /api/tasks/:id` and the home
page's weeks), a learning, a search result and `shipwake report --json`. Up to 0.5.0 some of them said `techs`,
so an agent reading `show` after writing an entry met two names for the same thing. Where the value is a
technology the item links to, it is `{id, name, kind}`; search results and the report carry the names only
(`["Node.js", "PostgreSQL"]`, no longer a comma-separated string). `techs` stays only inside the database (the
denormalized text the full-text index reads) and as the name of the activity poll's change counter, which is
not a list of technologies and is written by triggers.

## Collecting: search first, then each repository

GitHub's `contributionsCollection` returns nothing for most organization repositories, so repositories
are discovered with the search API (merged PRs and commits by the user), then filtered by
config exclusions and extended with manual additions. For each repository Shipwake lists the user's merged
PRs and the commits they authored on central branches (main, master, staging, develop, production by
default): direct commits and merges are work too.
Discovery never pages through every hit, because search allows 30 requests per minute and GitHub's secondary
rate limit stops bursts: it searches once with 100 results, then again excluding the repositories already
seen (`-repo:a/b`) until nothing new turns up, and gets exact counts for `shipwake repos` from one `repo:`
search's `total_count` where a round was incomplete. Search calls are spaced about 2 s apart, and every gh
call that hits a rate limit waits (`retry-after`, the primary limit's reset, or 60 s doubling, at most about
5 minutes per call) and is retried; other errors fail at once. Commits that belong to one of the user's PRs (its
commits, merge commit, or rebased copies, checked with the commit's associated pulls) are not queued twice.
Only the user's own PRs and their truly direct commits are recorded: a commit the user authored that
reached a central branch inside a merged PR opened by someone else (a release back-merge into develop,
say) is that person's PR, not the user's work to log, so it is not queued. A commit in no merged PR is
direct. When a later collect finds a still pending commit that these rules exclude, it marks it skipped
with a note saying why; recorded sources are never changed.
Everything is queued in `sources` with a unique `(repo, kind, ref)`, so collecting is idempotent.

A collect without `--since` goes back to a day before the last collect, and only 30 days on the first one.
That first window is a silent limit an owner easily takes for "everything", so the first collect says it
(0.5.1): the CLI prints "First collect: only the last 30 days (since …). To include older work run shipwake
collect --since …", `--json` carries `since` and `first_collect` (`days`, `since`, `older_since`), and
the web UI shows the same note under the last collection, from `collect_runs.first_collect_days` (migration
`first_collect_days`, so a collect started from the CLI shows it too). The suggested date is the first of
the month a year earlier: a concrete command to copy, not a recommendation of how far to go. The web UI's
"Collect new work" (no months chosen) now runs `shipwake collect` without `--since` instead of `--since 1d`,
so it collects since the last collect like the CLI, and a first one from the web says how far it went too.

## gh, not a token of our own

All GitHub access goes through the `gh` CLI the developer already uses. When the configured account is
not the active one, Shipwake passes that account's token to `gh` through `GH_TOKEN` for its own calls,
so the active account is never switched.

## Tailscale or local only, identity instead of tokens

The server never binds 0.0.0.0. With Tailscale running it binds to 127.0.0.1 and the Tailscale IPv4, and
callers are identified with `tailscale whois`: the owner's devices (login saved at setup) can do
everything, other tailnet users can read (or nothing, per config), loopback is the owner. There are no
passwords or tokens to leak. Because loopback is trusted, the server also refuses unknown `Host` headers
(DNS rebinding) and cross-origin or non-JSON writes (CSRF).

Without Tailscale Shipwake runs in local-only mode instead of refusing to start (up to 0.2.0 it refused):
it binds 127.0.0.1 alone, prints `http://localhost:<port>`, the loopback caller is the owner and there are
no readers (non-loopback callers are refused without asking `tailscale whois`, should one ever get in).
Tailscale is what makes Shipwake useful from a phone, but it is a second install and a login, and a
developer who only wants the log on their own machine should not need it. The mode is chosen at start:
`--local` or config `network = "local"` force local only; `network = "auto"` (default) uses Tailscale when
`tailscale ip -4` answers; `network = "tailscale"` refuses to start without it, for owners who would
rather notice than silently lose access from their other devices. Doctor reports the mode, and the
wizard shows Tailscale as optional with what it adds. A config set up without Tailscale records no owner
login; the first start with Tailscale fills it in from this machine. HTTPS (`tailscale serve`) is not
part of this: plain http over the tailnet stays, which is why copying uses a fallback (above).

## TypeScript on Node, no build, no framework (history: the old implementation)

Replaced by the rewrite (workspaces, Hono, Drizzle, React, a tsdown bundle for releases; see "The rewrite" above).
The old reasoning:

One language for CLI, server and UI. Node's type stripping runs the `.ts` files directly; `tsc` only
type-checks in CI. Zero runtime dependencies (`node:sqlite`, `node:http`, `node:util` parseArgs, a
small TOML subset parser). The UI is vanilla JS with native ES modules, served by the same process.

## Skills for every agent: one shared copy, links where needed

Agents look for skills in different places. `~/.agents/skills/<name>/` is the de facto shared location,
read by Codex, Gemini CLI, Cursor, Copilot (CLI and VS Code), OpenCode, Amp, Goose, Windsurf/Devin, Cline,
Kiro CLI 3.7.1+ and Factory Droid (sources: agentskills.io's client implementation guide, the Claude Code
skills docs, vercel-labs/skills `src/agents/definitions.ts`). Claude Code reads only `~/.claude/skills`
(or `$CLAUDE_CONFIG_DIR/skills`) and follows symlinks. Aider has no skills support.

So Shipwake always writes one real copy to `~/.agents/skills/<name>/`, with a `.shipwake-version` marker
(version and source), even when no agent is detected yet, and links `<claude dir>/skills/<name>` to it
when Claude Code is present (`claude` on PATH, `~/.claude` or `$CLAUDE_CONFIG_DIR`), copying if the
symlink fails. One copy means one place to refresh: `shipwake update` reinstalls the skills after switching to
the new version, wherever Shipwake had installed them. The agents are one table in `backend/src/system/skills.ts` (id, name,
detection markers, own skills folder, reads the shared folder or not), so supporting another agent is one
row. `--agent`, `--skills-dir` and `--copy` are saved in the config, so updates install to the same places.

With `CLAUDE_CONFIG_DIR` set, Claude Code gets the link in both `$CLAUDE_CONFIG_DIR/skills` and
`~/.claude/skills` (0.5.1); status lists both and uninstall removes both, under the same ownership rules.
The variable belongs to the shell that ran `shipwake skills install`, not to every Claude Code session of the
user: a terminal, an IDE or another tool may start Claude Code without it (and read `~/.claude`), or with
it. Up to 0.5.0 only the variable's folder got the link, so those other sessions did not find the skills.
Two links to one shared copy cost nothing; a variable pointing at `~/.claude` is one folder, not two.

Kiro IDE and the Cursor CLI also read `~/.agents/skills` (the Cursor CLI's skills menu had a bug listing
them); the owner chose not to add per-agent links for them: one shared copy plus the Claude Code link,
and any folder the owner adds, keeps the installer simple. An agent that reads both `~/.claude/skills`
and `~/.agents/skills` may list each skill twice; both are the same files, and that is documented
rather than worked around.

Shipwake never overwrites or deletes a skill folder without its marker (or a symlink to its shared copy): it
reports it, and `doctor` asks the human to move it. There is no exception for copies from before the marker
(0.2.0 and older): nobody has such an install (see "No backward compatibility").

## Copy buttons work on plain http

The Clipboard API exists only in secure contexts (https or localhost), and Shipwake is usually opened over
plain http from another device (`http://<tailscale-name>:8790`), where `navigator.clipboard` is undefined.
Every copy button goes through one helper (`frontend/src/lib/clipboard.ts`): the
Clipboard API when it exists, otherwise `document.execCommand("copy")` on a hidden textarea, run
synchronously inside the click so the browser still counts it as a user action. execCommand is deprecated,
but it is the only way to copy on http and serving https is out of scope for now. When both fail, the text
is selected and a visible status line says "press Ctrl+C (⌘C on a Mac)"; that line is also the live
region, so the result is never silent.

## Entries go through temporary files, and tests clean up

The shipwake-record skill writes each entry to a temporary file and runs `shipwake add FILE`, instead of
piping a heredoc into `shipwake add -`: agent permission systems often block heredocs and pipes, and a file
is easy to fix and re-run after a validation error. Those files hold the owner's work (ticket text, code
details), so the skill deletes each one once it is recorded.

Each agent makes its own folder for them (`mktemp -d "${TMPDIR:-/tmp}/shipwake-XXXXXX"`), writes only there
and removes only that folder, by its exact path, at the end (0.5.1). Up to 0.5.0 every agent wrote
`/tmp/shipwake-entry-<ticket>.json` and cleaned up with `rm -f /tmp/shipwake-entry-*.json`; with several
agents recording the queue in parallel, the first to finish deleted the files the others were about to
add, and two agents on the same ticket overwrote each other's file. A random folder per run keeps them
apart without any coordination.

Tests write only to `:memory:` databases or to temporary folders they remove (`backend/src/test-helpers.ts`), because
hundreds of leftover clones and databases once piled up on developer machines. The old implementation's CI also failed
when a run left a new `shipwake-*` folder in the temp dir.

## Installed from a git clone, running the latest release (history: the old implementation)

Replaced by the release bundle (phase 3 above): users never clone the repository, `shipwake update` downloads releases,
and the config's `channel` and the "not on the release tag" update notice are gone. The old design:

Shipwake runs from its clone through the `./shipwake` launcher; `shipwake link` puts it on PATH. Configuration
and data live outside the clone (XDG paths), so the clone stays pristine.

`main` is the development branch: it can be ahead of the last release, half-migrated, or broken between
commits. Users should run what was released, so a clone is moved to a release tag:

- The first `./shipwake start` of an unconfigured clone that sits on a branch runs `git fetch --tags`, picks
  the highest `vX.Y.Z` tag in semver order, and checks it out (refusing if tracked files have local
  changes, which it never touches). It then re-runs itself from the release's code to finish the setup.
  With no release yet it stays on the branch and warns that the version is unreleased.
- Afterwards the version never changes by itself. Only `shipwake update` moves it, and only to the latest
  release tag, backing up the database and running forward-only migrations first. It compares the checked-out
  commit with the tag's commit, not only the version string: a clone on `main` just before the release commit
  already says that version in `package.json` but is not the release, so it is moved to the tag. A clone whose
  version is newer than every release is never moved back, and neither is one whose database schema is newer
  than the tag's migrations.
- `./shipwake start --dev` (config `channel = "dev"`) never moves the clone. It is for working on Shipwake;
  such a clone is updated with `git pull`, and `shipwake update` says so instead of acting.
- `shipwake doctor` and the web footer show the version and channel, so it is always clear what runs.

release-please stays the only way releases are made (see Releases below).

## No automatic start (for now)

Shipwake runs only while `shipwake start` runs in a terminal; Ctrl+C stops it cleanly (connections closed,
database checkpointed). A background service (systemd user unit, launchd agent) was built and then
deferred: it adds platform-specific code that CI cannot exercise on macOS, needs extra steps to survive
logout (`loginctl enable-linger`), must be restarted after every `shipwake update`, and hides where and
whether Shipwake is running. While Shipwake is young, an explicit foreground process is simpler to
understand, debug and update. Automatic start may come back later as an opt-in.

## Releases

SemVer from Conventional Commits via release-please: the version lives only in `package.json`; the
CLI (`--version`) and the web footer read it from there. Merging the release PR tags `vX.Y.Z` and
publishes the GitHub Release with the changelog; the release workflow then builds the bundle from the tag and attaches
it with `SHA256SUMS`, `install.sh` and a build provenance attestation. Tags and releases are never made by hand.
