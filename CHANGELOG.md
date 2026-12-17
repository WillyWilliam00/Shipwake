# Changelog

## [0.5.1](https://github.com/WillyWilliam00/Shipwake/compare/v0.5.0...v0.5.1) (2026-12-17)


### Bug Fixes

* link the Claude Code skills in ~/.claude/skills too ([11141b4](https://github.com/WillyWilliam00/Shipwake/commit/11141b4bb14acf1f385a7c10325bb3f30dcaf21d))
* no built-in technology list ([d9170c1](https://github.com/WillyWilliam00/Shipwake/commit/d9170c1e5c42cb2ccd8b77c4c40851515c333313))
* one name for technologies in the CLI JSON and the API ([4ed7cca](https://github.com/WillyWilliam00/Shipwake/commit/4ed7cca09851225febcd07516ea9a8c9b7d7dd7b))
* say clearly how far back a first collect went ([7e0dde2](https://github.com/WillyWilliam00/Shipwake/commit/7e0dde284dec3a964375bd339cd8e6c06d3b4f4a))
* temporary files of the record skill are per agent ([2eb8f96](https://github.com/WillyWilliam00/Shipwake/commit/2eb8f964ff39b7c9d71e042cd1a96a765ffa67b3))
* the entry schema says one entry or an array of entries ([4abef1a](https://github.com/WillyWilliam00/Shipwake/commit/4abef1a3af38785c8dc22e1c32936acca60a901e))

## [0.5.0](https://github.com/WillyWilliam00/Shipwake/compare/v0.4.0...v0.5.0) (2026-12-17)


### ⚠ BREAKING CHANGES

* devlog is renamed to Shipwake. The `devlog` command, the ~/.config/devlog and ~/.local/share/devlog folders and the DEVLOG_* variables are gone, with no alias and no migration: install Shipwake with its install.sh and run `shipwake start`.

### Features

* **backend:** activity endpoint for live progress ([c19abfe](https://github.com/WillyWilliam00/Shipwake/commit/c19abfee938152a34d6e7ea025b162495837217e))
* **backend:** activity heatmap ([86570b3](https://github.com/WillyWilliam00/Shipwake/commit/86570b3273f23ded5a7f38f62815693cf9122f1c))
* **backend:** database schema and FTS migration ([60f9a35](https://github.com/WillyWilliam00/Shipwake/commit/60f9a3557ac462fdabe876c0498a6a38e134d245))
* **backend:** profile and usage queries ([e67cd5d](https://github.com/WillyWilliam00/Shipwake/commit/e67cd5da79473403df9120909984b9c5a0d1850b))
* **backend:** services, GitHub collection and system helpers ([76665ab](https://github.com/WillyWilliam00/Shipwake/commit/76665ab9da50ceebbfa715f41e0252bd19a70903))
* **backend:** the command line ([de002b8](https://github.com/WillyWilliam00/Shipwake/commit/de002b8f67bf5d0c087fc1e542adb313a7e7b489))
* **backend:** the HTTP API ([475686d](https://github.com/WillyWilliam00/Shipwake/commit/475686dd05c118d98cf1a6f3aa3ea9d8cac7169b))
* **backend:** update, rollback and uninstall from releases ([163a73b](https://github.com/WillyWilliam00/Shipwake/commit/163a73b9189355bd5a544d18db0a94b6f6637d1c))
* **dev:** format and lint on edit, check before stop ([e86570d](https://github.com/WillyWilliam00/Shipwake/commit/e86570d7393b993d6e9738a6f69b5aa6558794c6))
* **dev:** guard dangerous shell commands for agents ([a86fa12](https://github.com/WillyWilliam00/Shipwake/commit/a86fa12b994cff521ac2c24d812d98ca9395743b))
* **dev:** guard protected paths ([f7d6317](https://github.com/WillyWilliam00/Shipwake/commit/f7d63177dbbac2968de1487b6752dff9569e5fe4))
* **dev:** run the agent hooks in Codex ([7e77743](https://github.com/WillyWilliam00/Shipwake/commit/7e777437b0147b8c3002907c3dadba472086e9a8))
* **dev:** run the agent hooks in Cursor ([c6b8a0d](https://github.com/WillyWilliam00/Shipwake/commit/c6b8a0d70759966992dbc64c00d12babee866483))
* **dev:** scan for secrets and customer data ([fc678bd](https://github.com/WillyWilliam00/Shipwake/commit/fc678bd11be2b947dadbde7f00c2dfb7e3fb66e5))
* **frontend:** command palette on Ctrl+K / ⌘K ([b1676be](https://github.com/WillyWilliam00/Shipwake/commit/b1676be51a69897f08a4834ec08c1a2968022620))
* **frontend:** profile page ([629ca6b](https://github.com/WillyWilliam00/Shipwake/commit/629ca6b9312a1fe1ed31e29ca1dd9509d9d72adb))
* **frontend:** technology profile and heatmap ([f1d3c03](https://github.com/WillyWilliam00/Shipwake/commit/f1d3c038c66f04e018b93c4d9bee940b8a36a371))
* **frontend:** the web UI in React ([d5692e2](https://github.com/WillyWilliam00/Shipwake/commit/d5692e21498028dc5c4dfa2eb123bb39f1c22f60))
* install.sh ([057a8e9](https://github.com/WillyWilliam00/Shipwake/commit/057a8e979ceba66207c3e98f12c1b09763b391ec))
* **shared:** zod schemas for entries and the API ([42ae10e](https://github.com/WillyWilliam00/Shipwake/commit/42ae10ed96900393ad05c0690eae75c4ca2a9d09))


### Bug Fixes

* **frontend:** the search box follows Back and Forward ([2feed32](https://github.com/WillyWilliam00/Shipwake/commit/2feed32c2e1691971ca9002191b8cd60f627e0b6))


### Code Refactoring

* rename devlog to Shipwake in packages, CLI and paths ([8bc6b2c](https://github.com/WillyWilliam00/Shipwake/commit/8bc6b2c41cf7673e02b894e973b83b30ed56805f))

## [0.4.0](https://github.com/WillyWilliam00/devlog/compare/v0.3.0...v0.4.0) (2026-12-15)


### Features

* "Where from?" on every technology: its tasks and learnings with their PRs and commits ([2469289](https://github.com/WillyWilliam00/devlog/commit/2469289f0618db9ebbe1922d8a40cbb839b8bf47))


### Bug Fixes

* the technologies page no longer scrolls sideways on a phone ([c342f7d](https://github.com/WillyWilliam00/devlog/commit/c342f7ddb578309fb1ae97c55857ca0daacc1857))

## [0.3.0](https://github.com/WillyWilliam00/devlog/compare/v0.2.0...v0.3.0) (2026-12-15)


### Features

* "Not a technology": devlog tech ignore|unignore, devlog add drops ignored names ([d2d1fdf](https://github.com/WillyWilliam00/devlog/commit/d2d1fdfd843fb4f9c944dd6c20d6f5072c96a384))
* install the skills for every agent (shared ~/.agents/skills copy, Claude Code link, skills status|uninstall) ([a3d1fe2](https://github.com/WillyWilliam00/devlog/commit/a3d1fe22b83a50e5241c3bf8b753a8350be5447a))
* local-only mode without Tailscale (127.0.0.1, http://localhost, loopback is the owner) ([9608e8d](https://github.com/WillyWilliam00/devlog/commit/9608e8dba26c6438c0c6fa1545ab8939b550a849))


### Bug Fixes

* copy buttons work on plain http (execCommand fallback, visible hint when copying fails) ([dea7f27](https://github.com/WillyWilliam00/devlog/commit/dea7f2742c6cddd0c06baa1cafb3a78552d310e7))
* devlog-record tags only technologies the owner worked with; involved systems go to keywords ([c567454](https://github.com/WillyWilliam00/devlog/commit/c5674547feebc1471cb071852b0d40596a2eeb4c))
* devlog-record writes entries to temporary files (no heredoc) and deletes them afterwards ([3391738](https://github.com/WillyWilliam00/devlog/commit/33917384b59499d09d765fdd532cc62be241f2ec))
* tests remove their temporary folders, and CI fails if any devlog-* folder is left in /tmp ([6329afe](https://github.com/WillyWilliam00/devlog/commit/6329afe95deaa32f86c0b15aa9874ecca8b3703d))

## [0.2.0](https://github.com/WillyWilliam00/devlog/compare/v0.1.0...v0.2.0) (2026-12-15)


### Features

* a PR or commit can belong to several tasks (task_sources), with devlog task split ([c37734d](https://github.com/WillyWilliam00/devlog/commit/c37734dabe22938f6ed35d36bd18e0852cdc5094))
* edit a task and remove its keywords and technologies (devlog task edit); tech review lists unused technologies and devlog tech delete removes them ([c37734d](https://github.com/WillyWilliam00/devlog/commit/c37734dabe22938f6ed35d36bd18e0852cdc5094))
* edit or delete a learning (devlog learning edit|delete, owner-only in the web UI) ([c37734d](https://github.com/WillyWilliam00/devlog/commit/c37734dabe22938f6ed35d36bd18e0852cdc5094))
* new repositories wait for the owner's approval (devlog repos review|approve|exclude, web notice) ([c37734d](https://github.com/WillyWilliam00/devlog/commit/c37734dabe22938f6ed35d36bd18e0852cdc5094))


### Bug Fixes

* devlog update moves a clone that is not exactly at the latest release tag ([93d3b3e](https://github.com/WillyWilliam00/devlog/commit/93d3b3e8d83fb390ceb71ba7fcdeb720c3c759ec))

## 0.1.0 (2026-12-15)


### Features

* devlog v1 ([#1](https://github.com/WillyWilliam00/devlog/issues/1)) ([18a2bc3](https://github.com/WillyWilliam00/devlog/commit/18a2bc3016b9d877c911e7acea19b49939309965))


### Bug Fixes

* skip the user's commits that reached a central branch through someone else's PR ([#5](https://github.com/WillyWilliam00/devlog/issues/5)) ([dc38a31](https://github.com/WillyWilliam00/devlog/commit/dc38a31bb99485b1ccbd0176e9febdfec64c0572))
* stay under GitHub's GraphQL node limit in collect ([#4](https://github.com/WillyWilliam00/devlog/issues/4)) ([22a0ed8](https://github.com/WillyWilliam00/devlog/commit/22a0ed87ca7b654edeae151fd725da6799a80adf))
* survive GitHub's rate limits in collect; stop truncating piped --json output ([#6](https://github.com/WillyWilliam00/devlog/issues/6)) ([eb7d9cf](https://github.com/WillyWilliam00/devlog/commit/eb7d9cfaac75e798a654576c1d8fb6f7710c24c2))
