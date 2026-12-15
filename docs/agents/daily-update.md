# Daily update (for agents)

Once a day: collect new work from GitHub, record it, and send the owner a short summary.

## Steps

```sh
devlog collect --json            # since the last collect (minus a day of overlap); idempotent
devlog queue --json              # pending sources
```

1. If `counts.pending` > 0, process the queue with the **devlog-record** skill until it is empty.
   Sources counted as `awaiting_approval` belong to repositories devlog found for the first time: do not
   record or skip them, and never approve or exclude a repository yourself. List them for the owner
   (`devlog repos review --json`: name, queued PRs and commits) and ask whether to keep or exclude each
   (`devlog repos approve|exclude OWNER/NAME`, or Keep / Exclude in the web UI). Once kept, their sources
   show up in `devlog queue` for the next run.
2. `devlog report --since 1d` prints a deterministic Markdown summary of new and updated tasks,
   learnings, new technologies to review and repositories awaiting approval. Use `--since` matching the schedule (e.g. `3d` after a weekend).
3. Send the report where the owner wants it (the chat that scheduled you, Slack, email…). Add one line
   per new technology asking whether to keep it or merge it, and the web link
   (`http://<machine>.<tailnet>.ts.net:8790/tech`). Put repositories awaiting approval first: their work
   is not in the log until the owner answers.
4. If `collect` exits with 3, some repositories failed (listed in `errors`): mention them; typical
   causes are a revoked token (`gh auth status`, the human fixes it) or a repository that no longer exists.

Nothing new is a valid outcome: report "no new work recorded".

## Scheduling

Use the scheduler of the platform you run on; devlog has none of its own.

- **Orca**: create an automation that runs daily in the devlog clone with the prompt
  "Run the devlog daily update following docs/agents/daily-update.md and send me the report."
- **cron + Claude Code** (machine that is on daily):

  ```cron
  30 8 * * 1-5  cd ~/devlog && claude -p "Run the devlog daily update following docs/agents/daily-update.md. Print the report." >> ~/.local/share/devlog/daily.log 2>&1
  ```

  Running unattended, Claude Code must be allowed to run `devlog` and `gh` without prompting, e.g. add
  `--allowedTools "Bash(devlog:*) Bash(gh:*)"` to the command.
- **Codex**: `codex exec "Run the devlog daily update following docs/agents/daily-update.md"` from cron, the same way.

The machine's `gh` must stay logged in and Tailscale up; `devlog doctor --json` in the job's first step
catches both.
