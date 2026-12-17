# Daily update (for agents)

Once a day: collect new work from GitHub, record it, and send the owner a short summary. Shipwake is installed (the
`shipwake` command, see [setup.md](setup.md)); everything below runs from any directory.

## Steps

```sh
shipwake doctor --json             # gh still logged in, setup done; stop and tell the owner if a required check fails
shipwake collect --json            # since the last collect (minus a day of overlap); idempotent
shipwake queue --json              # pending sources
```

1. If `counts.pending` > 0, process the queue with the **shipwake-record** skill until it is empty.
   Sources counted as `awaiting_approval` belong to repositories Shipwake found for the first time: do not record or
   skip them, and never approve or exclude a repository yourself. List them for the owner (`shipwake repos review
--json`: name, queued PRs and commits) and ask whether to keep or exclude each (`shipwake repos approve|exclude
OWNER/NAME`, or Keep / Exclude in the web UI). Once kept, their sources show up in `shipwake queue` for the next run.
2. `shipwake report --since 1d` prints a deterministic Markdown summary of new and updated tasks, learnings, new
   technologies to review and repositories awaiting approval. Use a `--since` matching the schedule (e.g. `3d` after
   a weekend).
3. Send the report where the owner wants it (the chat that scheduled you, Slack, email…). Put repositories awaiting
   approval first: their work is not in the log until the owner answers. Add one line per new technology asking
   whether to keep it or merge it, and the web link (`http://<machine>.<tailnet>.ts.net:8790/tech`, or
   `http://localhost:8790/tech` in local-only mode).
4. If `collect` exits with 3, some repositories failed (listed in `errors`): mention them. Typical causes are an
   expired `gh` login (`gh auth status`; the owner fixes it, never log in for them) or a repository that no longer
   exists.

Nothing new is a valid outcome: report "no new work recorded". The web UI does not need to be running for any of this;
the CLI works on the database directly.

## Scheduling

Use the scheduler of the platform you run on; Shipwake has none of its own. The prompt is the same everywhere:
"Run the Shipwake daily update: `shipwake collect`, record the queue with the shipwake-record skill, then send me
`shipwake report --since 1d` with the repositories awaiting my approval first."

- **Orca, Claude Code or Codex automations**: create a daily automation with that prompt.
- **cron + Claude Code** (on a machine that is on every day):

  ```cron
  30 8 * * 1-5  claude -p "Run the Shipwake daily update: shipwake collect, record the queue with the shipwake-record skill, then print shipwake report --since 1d." >> ~/.local/share/shipwake/daily.log 2>&1
  ```

  Running unattended, Claude Code must be allowed to run `shipwake` and `gh` without prompting, e.g. add
  `--allowedTools "Bash(shipwake:*) Bash(gh:*)"` to the command. cron has a short PATH: use `~/.local/bin/shipwake` or set
  `PATH` in the crontab.

- **cron + Codex**: `codex exec "<the prompt>"` the same way.

The machine's `gh` must stay logged in; the `shipwake doctor --json` at the start of the routine catches it.
