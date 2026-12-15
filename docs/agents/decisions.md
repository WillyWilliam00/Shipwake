# Design decisions

Why devlog is built the way it is. Change these deliberately.

## An agent extracts, the CLI writes

Reading a PR and deciding what was done, which technologies and what is worth remembering needs judgment:
an AI agent (Claude Code, Codex or another agent that reads skills) does it, guided by `skills/devlog-record`. Writing needs consistency:
only the CLI writes, through one validated entry format (`schema/entry.schema.json`), in one transaction
per entry. The agent never touches SQL, so the schema can evolve without retraining anyone, and every
write path (CLI, web UI) shares the same code.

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
`devlog add` only ever adds links; it never moves a source from one task to another.

Up to 0.1.0 a source had a single task, so a PR with three tickets was often recorded as one task whose
ticket was "A-1 A-2 A-3". The 0.2.0 migration moves the existing links to `task_sources` but does not
split those tasks: splitting cannot be done without guessing (which part of the summary, the solution and
the learnings belongs to which ticket; whether "A-1 follow-up" is a list of keys at all), and a migration
that rewrites what the owner wrote cannot be reviewed. `devlog doctor` lists such tasks instead, and
`devlog task split ID` splits one explicitly: one task per key, linked to the same sources, each starting
with a copy of the text, keywords, technologies and learnings, to be refined with `devlog task edit` and
`devlog learning edit|delete`. A key that already has its own task keeps its own text and only gains the
links. Only ticket fields made of keys (`ABC-123`) separated by spaces, commas or semicolons are split.

## Corrections go through the CLI too

`devlog add` matches a task's learnings by title, so re-running an extraction updates them; a wrong title
cannot be fixed that way, it would add a second learning. `devlog learning edit` and `devlog task edit`
change titles, text, keywords and technologies in place, and `devlog learning delete` removes a learning;
the web UI offers the same for learnings to the owner. Full-text search follows through the triggers.
A technology left without tasks and learnings is listed by `devlog tech review` as unused and deleted only
on request (`devlog tech delete`, which refuses while it is still linked): an empty technology may be about
to be used again, and its aliases are worth keeping until the owner decides.

## "Not a technology" is remembered

Some names the agent tags are not technologies for the owner (an internal service that was only involved,
a team name). Removing one used to take an edit per task and learning plus `devlog tech delete`, and the
next extraction created it again. `devlog tech ignore NAME` (the "Not a technology" button on the review
card and the technology page) does it in one transaction: unlinks it from every task and learning,
deletes it, and stores its normalized name and aliases in `ignored_techs` (migration 0003). `devlog add`
then drops those names, also as a parent or in a learning, and reports them in `ignored_technologies`:
not an error, because rejecting the whole entry over one tag would stop the agent's run for nothing. The
skill tells the agent not to re-add them under another spelling. Edits (`task edit --add-tech`, the
learning editor) refuse an ignored name with a message pointing to `devlog tech unignore`, since there the
owner is choosing it explicitly. Unignoring restores the whole group of names but not the links removed,
which are gone with the technology; the next entry naming it creates it again. The ignore list is data,
not config: it is about this log's content, like aliases.

## "Where from?" shows the records, not a description

A technology the agent created can be a name the owner does not recognize when reviewing it ("Vaul"). Every
technology in the web UI (the review cards, the table of all technologies, the technology page) has a
"Where from?" button that opens a native modal `<dialog>` with the tasks and learnings tagged with it, each
with its pull requests and commits linked to GitHub; `devlog tech show NAME` prints the same, and both read
`GET /api/tech/:id/sources`, which readers can use like the other read endpoints. The data is only what is
already recorded (`task_tech`, `learning_tech`, `task_sources`); a learning's sources are its task's. There
is deliberately no description of the technology or documentation link: the record skill would have to
write them, and the records that brought the name in already say what it was used for. The dialog is
loaded on open, one per page, and closes when a link inside it is followed.

## New repositories need approval

Search finds every repository the user touched, including ones they would not want in their log (a
client's repository, a one-off contribution). collect therefore still queues a never-seen repository's
sources, so nothing is lost, but marks the repository `pending-approval` in `repos`, and `devlog queue`
does not hand those sources to the agent (they are counted as `awaiting_approval`). The owner keeps or
excludes it (`devlog repos approve|exclude`, or the notice shown to the owner on every page and in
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
(lowercase, letters and digits only) that points to one canonical technology. Generic aliases ship in
`seed/aliases.toml` and are applied lazily (a seeded technology is created, as already reviewed, the
first time an entry mentions it). Unknown names become new technologies flagged `is_new` for the owner
to keep or merge; merging moves the links and turns the old name into an alias, so it never comes back
as a duplicate. Search expands a technology in the query to all its names.

## Collecting: search first, then each repository

GitHub's `contributionsCollection` returns nothing for most organization repositories, so repositories
are discovered with the search API (merged PRs and commits by the user), then filtered by
config exclusions and extended with manual additions. For each repository devlog lists the user's merged
PRs and the commits they authored on central branches (main, master, staging, develop, production by
default): direct commits and merges are work too.
Discovery never pages through every hit, because search allows 30 requests per minute and GitHub's secondary
rate limit stops bursts: it searches once with 100 results, then again excluding the repositories already
seen (`-repo:a/b`) until nothing new turns up, and gets exact counts for `devlog repos` from one `repo:`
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

## gh, not a token of our own

All GitHub access goes through the `gh` CLI the developer already uses. When the configured account is
not the active one, devlog passes that account's token to `gh` through `GH_TOKEN` for its own calls,
so the active account is never switched.

## Tailscale or local only, identity instead of tokens

The server never binds 0.0.0.0. With Tailscale running it binds to 127.0.0.1 and the Tailscale IPv4, and
callers are identified with `tailscale whois`: the owner's devices (login saved at setup) can do
everything, other tailnet users can read (or nothing, per config), loopback is the owner. There are no
passwords or tokens to leak. Because loopback is trusted, the server also refuses unknown `Host` headers
(DNS rebinding) and cross-origin or non-JSON writes (CSRF).

Without Tailscale devlog runs in local-only mode instead of refusing to start (up to 0.2.0 it refused):
it binds 127.0.0.1 alone, prints `http://localhost:<port>`, the loopback caller is the owner and there are
no readers (non-loopback callers are refused without asking `tailscale whois`, should one ever get in).
Tailscale is what makes devlog useful from a phone, but it is a second install and a login, and a
developer who only wants the log on their own machine should not need it. The mode is chosen at start:
`--local` or config `network = "local"` force local only; `network = "auto"` (default) uses Tailscale when
`tailscale ip -4` answers; `network = "tailscale"` refuses to start without it, for owners who would
rather notice than silently lose access from their other devices. Doctor reports the mode, and the
wizard shows Tailscale as optional with what it adds. A config set up without Tailscale records no owner
login; the first start with Tailscale fills it in from this machine. HTTPS (`tailscale serve`) is not
part of this: plain http over the tailnet stays, which is why copying uses a fallback (above).

## TypeScript on Node, no build, no framework

One language for CLI, server and UI. Node's type stripping runs the `.ts` files directly; `tsc` only
type-checks in CI. Zero runtime dependencies (`node:sqlite`, `node:http`, `node:util` parseArgs, a
small TOML subset parser). The UI is vanilla JS with native ES modules, served by the same process.

## Skills for every agent: one shared copy, links where needed

Agents look for skills in different places. `~/.agents/skills/<name>/` is the de facto shared location,
read by Codex, Gemini CLI, Cursor, Copilot (CLI and VS Code), OpenCode, Amp, Goose, Windsurf/Devin, Cline,
Kiro CLI 3.7.1+ and Factory Droid (sources: agentskills.io's client implementation guide, the Claude Code
skills docs, vercel-labs/skills `src/agents/definitions.ts`). Claude Code reads only `~/.claude/skills`
(or `$CLAUDE_CONFIG_DIR/skills`) and follows symlinks. Aider has no skills support.

So devlog always writes one real copy to `~/.agents/skills/<name>/`, with a `.devlog-version` marker
(version and source), even when no agent is detected yet, and links `<claude dir>/skills/<name>` to it
when Claude Code is present (`claude` on PATH, `~/.claude` or `$CLAUDE_CONFIG_DIR`), copying if the
symlink fails. One copy means one place to refresh: `devlog update` reinstalls the skills after moving the
clone, wherever devlog had installed them. The agents are one table in `src/skills.ts` (id, name,
detection markers, own skills folder, reads the shared folder or not), so supporting another agent is one
row. `--agent`, `--skills-dir` and `--copy` are saved in the config, so updates install to the same places.

Kiro IDE and the Cursor CLI also read `~/.agents/skills` (the Cursor CLI's skills menu had a bug listing
them); the owner chose not to add per-agent links for them: one shared copy plus the Claude Code link,
and any folder the owner adds, keeps the installer simple. An agent that reads both `~/.claude/skills`
and `~/.agents/skills` may list each skill twice; both are the same files, and that is documented
rather than worked around.

devlog never overwrites or deletes a skill folder without its marker (or a symlink to its shared copy): it
reports it, and `doctor` asks the human to move it. The one exception is a copy made by devlog 0.2.0 or
older, from before the marker: a folder whose `SKILL.md` names the skill and devlog and holds no file devlog
never shipped is replaced, since otherwise every existing install would have to be cleaned by hand.

## Copy buttons work on plain http

The Clipboard API exists only in secure contexts (https or localhost), and devlog is usually opened over
plain http from another device (`http://<tailscale-name>:8790`), where `navigator.clipboard` is undefined.
Every copy button goes through one helper (`web/clipboard.js`, used by `copyable()` in `web/lib.js`): the
Clipboard API when it exists, otherwise `document.execCommand("copy")` on a hidden textarea, run
synchronously inside the click so the browser still counts it as a user action. execCommand is deprecated,
but it is the only way to copy on http and serving https is out of scope for now. When both fail, the text
is selected and a visible status line says "press Ctrl+C (⌘C on a Mac)"; that line is also the live
region, so the result is never silent.

## Entries go through temporary files, and tests clean up

The devlog-record skill writes each entry to a temporary file (`/tmp/devlog-entry-<ticket>.json`) and runs
`devlog add FILE`, instead of piping a heredoc into `devlog add -`: agent permission systems often block
heredocs and pipes, and a file is easy to fix and re-run after a validation error. Those files hold the
owner's work (ticket text, code details), so the skill deletes each one once it is recorded and checks
that none is left at the end.

Tests write only under temporary folders made by `tempDir()` (`tests/helpers.ts`) or removed with
`t.after`, and CI fails when a run leaves a new `devlog-*` folder in the temp dir, because hundreds of
leftover clones and databases piled up on developer machines.

## Installed from a git clone, running the latest release

devlog runs from its clone through the `./devlog` launcher; `devlog link` puts it on PATH. Configuration
and data live outside the clone (XDG paths), so the clone stays pristine.

`main` is the development branch: it can be ahead of the last release, half-migrated, or broken between
commits. Users should run what was released, so a clone is moved to a release tag:

- The first `./devlog start` of an unconfigured clone that sits on a branch runs `git fetch --tags`, picks
  the highest `vX.Y.Z` tag in semver order, and checks it out (refusing if tracked files have local
  changes, which it never touches). It then re-runs itself from the release's code to finish the setup.
  With no release yet it stays on the branch and warns that the version is unreleased.
- Afterwards the version never changes by itself. Only `devlog update` moves it, and only to the latest
  release tag, backing up the database and running forward-only migrations first. It compares the checked-out
  commit with the tag's commit, not only the version string: a clone on `main` just before the release commit
  already says that version in `package.json` but is not the release, so it is moved to the tag. A clone whose
  version is newer than every release is never moved back, and neither is one whose database schema is newer
  than the tag's migrations.
- `./devlog start --dev` (config `channel = "dev"`) never moves the clone. It is for working on devlog;
  such a clone is updated with `git pull`, and `devlog update` says so instead of acting.
- `devlog doctor` and the web footer show the version and channel, so it is always clear what runs.

release-please stays the only way releases are made (see Releases below).

## No automatic start (for now)

devlog runs only while `./devlog start` runs in a terminal; Ctrl+C stops it cleanly (connections closed,
database checkpointed). A background service (systemd user unit, launchd agent) was built and then
deferred: it adds platform-specific code that CI cannot exercise on macOS, needs extra steps to survive
logout (`loginctl enable-linger`), must be restarted after every `devlog update`, and hides where and
whether devlog is running. While devlog is young, an explicit foreground process is simpler to
understand, debug and update. Automatic start may come back later as an opt-in.

## Releases

SemVer from Conventional Commits via release-please: the version lives only in `package.json`; the
CLI (`--version`) and the web footer read it from there. Merging the release PR tags `vX.Y.Z` and
publishes the GitHub Release with the changelog.
