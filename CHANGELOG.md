# Changelog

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
