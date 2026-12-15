-- devlog schema v1. Migrations are forward-only: never edit a released file, add a new one.

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE technologies (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind       TEXT NOT NULL DEFAULT 'tool'
             CHECK (kind IN ('language','framework','platform','service','tool','library')),
  parent_id  INTEGER REFERENCES technologies(id) ON DELETE SET NULL,
  is_new     INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

-- Every technology also has its own name as an alias, so lookups only ever hit this table.
CREATE TABLE tech_aliases (
  alias_norm TEXT PRIMARY KEY,
  alias      TEXT NOT NULL,
  tech_id    INTEGER NOT NULL REFERENCES technologies(id) ON DELETE CASCADE
);
CREATE INDEX tech_aliases_tech ON tech_aliases(tech_id);

-- One task per ticket. Tasks without a ticket use a synthetic key derived from their first source.
CREATE TABLE tasks (
  id          INTEGER PRIMARY KEY,
  repo        TEXT NOT NULL,
  key         TEXT NOT NULL,
  ticket      TEXT,
  title       TEXT NOT NULL,
  summary     TEXT NOT NULL DEFAULT '',
  problem     TEXT NOT NULL DEFAULT '',
  solution    TEXT NOT NULL DEFAULT '',
  keywords    TEXT NOT NULL DEFAULT '',
  techs       TEXT NOT NULL DEFAULT '',   -- denormalized canonical tech names, for full-text search
  first_at    TEXT,
  last_at     TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (repo, key)
);
CREATE INDEX tasks_last_at ON tasks(last_at);

-- PRs and commits. state: pending (collected, waiting for an agent), done (recorded), skipped.
CREATE TABLE sources (
  id           INTEGER PRIMARY KEY,
  task_id      INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  repo         TEXT NOT NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('pr','commit')),
  ref          TEXT NOT NULL,
  branch       TEXT,
  url          TEXT,
  title        TEXT,
  merged_at    TEXT,
  additions    INTEGER,
  deletions    INTEGER,
  state        TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','done','skipped')),
  note         TEXT,
  collected_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (repo, kind, ref)
);
CREATE INDEX sources_state ON sources(state);
CREATE INDEX sources_task ON sources(task_id);

CREATE TABLE learnings (
  id          INTEGER PRIMARY KEY,
  task_id     INTEGER REFERENCES tasks(id) ON DELETE SET NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  keywords    TEXT NOT NULL DEFAULT '',
  techs       TEXT NOT NULL DEFAULT '',
  learned_at  TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  UNIQUE (task_id, title)
);
CREATE INDEX learnings_learned_at ON learnings(learned_at);

CREATE TABLE task_tech (
  task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tech_id INTEGER NOT NULL REFERENCES technologies(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, tech_id)
);
CREATE INDEX task_tech_tech ON task_tech(tech_id);

CREATE TABLE learning_tech (
  learning_id INTEGER NOT NULL REFERENCES learnings(id) ON DELETE CASCADE,
  tech_id     INTEGER NOT NULL REFERENCES technologies(id) ON DELETE CASCADE,
  PRIMARY KEY (learning_id, tech_id)
);
CREATE INDEX learning_tech_tech ON learning_tech(tech_id);

-- Full-text search: external-content FTS5 tables kept in sync by triggers.
CREATE VIRTUAL TABLE tasks_fts USING fts5(
  title, summary, problem, solution, keywords, techs, repo, ticket,
  content='tasks', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER tasks_ai AFTER INSERT ON tasks BEGIN
  INSERT INTO tasks_fts(rowid, title, summary, problem, solution, keywords, techs, repo, ticket)
  VALUES (new.id, new.title, new.summary, new.problem, new.solution, new.keywords, new.techs, new.repo, new.ticket);
END;
CREATE TRIGGER tasks_ad AFTER DELETE ON tasks BEGIN
  INSERT INTO tasks_fts(tasks_fts, rowid, title, summary, problem, solution, keywords, techs, repo, ticket)
  VALUES ('delete', old.id, old.title, old.summary, old.problem, old.solution, old.keywords, old.techs, old.repo, old.ticket);
END;
CREATE TRIGGER tasks_au AFTER UPDATE ON tasks BEGIN
  INSERT INTO tasks_fts(tasks_fts, rowid, title, summary, problem, solution, keywords, techs, repo, ticket)
  VALUES ('delete', old.id, old.title, old.summary, old.problem, old.solution, old.keywords, old.techs, old.repo, old.ticket);
  INSERT INTO tasks_fts(rowid, title, summary, problem, solution, keywords, techs, repo, ticket)
  VALUES (new.id, new.title, new.summary, new.problem, new.solution, new.keywords, new.techs, new.repo, new.ticket);
END;

CREATE VIRTUAL TABLE learnings_fts USING fts5(
  title, body, keywords, techs,
  content='learnings', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
CREATE TRIGGER learnings_ai AFTER INSERT ON learnings BEGIN
  INSERT INTO learnings_fts(rowid, title, body, keywords, techs)
  VALUES (new.id, new.title, new.body, new.keywords, new.techs);
END;
CREATE TRIGGER learnings_ad AFTER DELETE ON learnings BEGIN
  INSERT INTO learnings_fts(learnings_fts, rowid, title, body, keywords, techs)
  VALUES ('delete', old.id, old.title, old.body, old.keywords, old.techs);
END;
CREATE TRIGGER learnings_au AFTER UPDATE ON learnings BEGIN
  INSERT INTO learnings_fts(learnings_fts, rowid, title, body, keywords, techs)
  VALUES ('delete', old.id, old.title, old.body, old.keywords, old.techs);
  INSERT INTO learnings_fts(rowid, title, body, keywords, techs)
  VALUES (new.id, new.title, new.body, new.keywords, new.techs);
END;
