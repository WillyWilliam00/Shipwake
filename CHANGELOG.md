# Changelog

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
