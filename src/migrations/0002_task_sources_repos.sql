-- devlog schema v2: a PR or commit can belong to several tasks (one per ticket it closes), and
-- repositories need the owner's approval before their sources reach the agent. Forward-only.

-- Many-to-many between tasks and sources. A source's queue state (pending/done/skipped) stays on the source.
CREATE TABLE task_sources (
  task_id   INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  source_id INTEGER NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, source_id)
);
CREATE INDEX task_sources_source ON task_sources(source_id);

INSERT INTO task_sources(task_id, source_id) SELECT task_id, id FROM sources WHERE task_id IS NOT NULL;
DROP INDEX sources_task;
ALTER TABLE sources DROP COLUMN task_id;

-- Repositories seen by collect. pending-approval: found for the first time, its sources wait for the owner.
CREATE TABLE repos (
  name          TEXT PRIMARY KEY COLLATE NOCASE,
  state         TEXT NOT NULL DEFAULT 'pending-approval' CHECK (state IN ('approved','excluded','pending-approval')),
  first_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  decided_at    TEXT
);

-- Repositories the owner already worked with (recorded tasks, or sources an agent recorded or skipped) are approved.
-- Repositories with only queued sources were never looked at: the owner confirms them once.
INSERT OR IGNORE INTO repos(name, state, decided_at)
  SELECT repo, 'approved', strftime('%Y-%m-%dT%H:%M:%SZ','now') FROM tasks
  UNION SELECT repo, 'approved', strftime('%Y-%m-%dT%H:%M:%SZ','now') FROM sources WHERE state != 'pending';
INSERT OR IGNORE INTO repos(name, state) SELECT DISTINCT repo, 'pending-approval' FROM sources;
