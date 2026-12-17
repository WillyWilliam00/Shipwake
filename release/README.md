# Shipwake

A searchable log of your engineering work, built from GitHub by an AI agent and served over Tailscale.

This archive is a release of Shipwake: the server and command line (plain JavaScript, every dependency included), the
web UI, the database migrations and the agent skills. It needs Node.js 22.16 or newer and nothing else.

## Install

The usual way is the install script, which downloads this archive, verifies it and keeps the previous version for a
rollback:

```sh
curl -fsSL https://github.com/WillyWilliam00/Shipwake/releases/latest/download/install.sh | sh
```

By hand: verify the archive (`sha256sum --check --ignore-missing SHA256SUMS`, on macOS
`shasum -a 256 --check --ignore-missing SHA256SUMS`, and `gh attestation verify shipwake-<version>.tar.gz --repo
WillyWilliam00/Shipwake`), extract it anywhere and run `bin/shipwake start`. `shipwake update` only manages copies installed
by the script.

## Use

```sh
shipwake start      # first run: creates the config and database, prints the address of the setup page
shipwake doctor     # what is missing and how to fix it
shipwake --help
```

Your data stays outside this folder: the database in `~/.local/share/shipwake/shipwake.db`, the configuration in
`~/.config/shipwake/config.toml`.

`shipwake update` installs the latest release beside this one (`--check` only looks, `--rollback` returns to the
previous version); `shipwake uninstall` removes Shipwake and keeps your data unless you add `--purge`.

Documentation, source and issues: https://github.com/WillyWilliam00/Shipwake
