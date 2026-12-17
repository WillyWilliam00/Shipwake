# devlog

A searchable log of your engineering work, built from GitHub by an AI agent and served over Tailscale.

This archive is a release of devlog: the server and command line (plain JavaScript, every dependency included), the
web UI, the database migrations and the agent skills. It needs Node.js 22.16 or newer and nothing else.

## Install

The usual way is the install script, which downloads this archive, verifies it and keeps the previous version for a
rollback:

```sh
curl -fsSL https://github.com/WillyWilliam00/devlog/releases/latest/download/install.sh | sh
```

By hand: verify the archive (`sha256sum --check --ignore-missing SHA256SUMS`, on macOS
`shasum -a 256 --check --ignore-missing SHA256SUMS`, and `gh attestation verify devlog-<version>.tar.gz --repo
WillyWilliam00/devlog`), extract it anywhere and run `bin/devlog start`. `devlog update` only manages copies installed
by the script.

## Use

```sh
devlog start      # first run: creates the config and database, prints the address of the setup page
devlog doctor     # what is missing and how to fix it
devlog --help
```

Your data stays outside this folder: the database in `~/.local/share/devlog/devlog.db`, the configuration in
`~/.config/devlog/config.toml`.

`devlog update` installs the latest release beside this one (`--check` only looks, `--rollback` returns to the
previous version); `devlog uninstall` removes devlog and keeps your data unless you add `--purge`.

Documentation, source and issues: https://github.com/WillyWilliam00/devlog
