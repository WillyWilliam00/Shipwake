-- What the Drizzle schema cannot express, hence this custom migration.
--
-- Full-text search: external-content FTS5 tables over tasks and learnings, kept in sync by triggers so that no
-- write path can forget the index.
CREATE VIRTUAL TABLE `tasks_fts` USING fts5(
  title, summary, problem, solution, keywords, techs, repo, ticket,
  content='tasks', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE TRIGGER `tasks_ai` AFTER INSERT ON `tasks` BEGIN
  INSERT INTO tasks_fts(rowid, title, summary, problem, solution, keywords, techs, repo, ticket)
  VALUES (new.id, new.title, new.summary, new.problem, new.solution, new.keywords, new.techs, new.repo, new.ticket);
END;
--> statement-breakpoint
CREATE TRIGGER `tasks_ad` AFTER DELETE ON `tasks` BEGIN
  INSERT INTO tasks_fts(tasks_fts, rowid, title, summary, problem, solution, keywords, techs, repo, ticket)
  VALUES ('delete', old.id, old.title, old.summary, old.problem, old.solution, old.keywords, old.techs, old.repo, old.ticket);
END;
--> statement-breakpoint
CREATE TRIGGER `tasks_au` AFTER UPDATE ON `tasks` BEGIN
  INSERT INTO tasks_fts(tasks_fts, rowid, title, summary, problem, solution, keywords, techs, repo, ticket)
  VALUES ('delete', old.id, old.title, old.summary, old.problem, old.solution, old.keywords, old.techs, old.repo, old.ticket);
  INSERT INTO tasks_fts(rowid, title, summary, problem, solution, keywords, techs, repo, ticket)
  VALUES (new.id, new.title, new.summary, new.problem, new.solution, new.keywords, new.techs, new.repo, new.ticket);
END;
--> statement-breakpoint
CREATE VIRTUAL TABLE `learnings_fts` USING fts5(
  title, body, keywords, techs,
  content='learnings', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
--> statement-breakpoint
CREATE TRIGGER `learnings_ai` AFTER INSERT ON `learnings` BEGIN
  INSERT INTO learnings_fts(rowid, title, body, keywords, techs)
  VALUES (new.id, new.title, new.body, new.keywords, new.techs);
END;
--> statement-breakpoint
CREATE TRIGGER `learnings_ad` AFTER DELETE ON `learnings` BEGIN
  INSERT INTO learnings_fts(learnings_fts, rowid, title, body, keywords, techs)
  VALUES ('delete', old.id, old.title, old.body, old.keywords, old.techs);
END;
--> statement-breakpoint
CREATE TRIGGER `learnings_au` AFTER UPDATE ON `learnings` BEGIN
  INSERT INTO learnings_fts(learnings_fts, rowid, title, body, keywords, techs)
  VALUES ('delete', old.id, old.title, old.body, old.keywords, old.techs);
  INSERT INTO learnings_fts(rowid, title, body, keywords, techs)
  VALUES (new.id, new.title, new.body, new.keywords, new.techs);
END;
--> statement-breakpoint
-- Change counters: every write bumps the counter of the areas it touches, so the server can tell which areas another
-- process (the CLI, an agent recording the queue) changed and tell the web UI what to refetch.
INSERT INTO `change_counters` (`area`, `version`) VALUES
  ('tasks', 0), ('techs', 0), ('learnings', 0), ('repos', 0), ('queue', 0), ('collect', 0);
--> statement-breakpoint
CREATE TRIGGER `tasks_changed_ai` AFTER INSERT ON `tasks` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'tasks';
END;
--> statement-breakpoint
CREATE TRIGGER `tasks_changed_au` AFTER UPDATE ON `tasks` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'tasks';
END;
--> statement-breakpoint
CREATE TRIGGER `tasks_changed_ad` AFTER DELETE ON `tasks` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'tasks';
END;
--> statement-breakpoint
CREATE TRIGGER `task_sources_changed_ai` AFTER INSERT ON `task_sources` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'tasks';
END;
--> statement-breakpoint
CREATE TRIGGER `task_sources_changed_ad` AFTER DELETE ON `task_sources` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'tasks';
END;
--> statement-breakpoint
CREATE TRIGGER `task_tech_changed_ai` AFTER INSERT ON `task_tech` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area IN ('tasks', 'techs');
END;
--> statement-breakpoint
CREATE TRIGGER `task_tech_changed_ad` AFTER DELETE ON `task_tech` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area IN ('tasks', 'techs');
END;
--> statement-breakpoint
CREATE TRIGGER `learnings_changed_ai` AFTER INSERT ON `learnings` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'learnings';
END;
--> statement-breakpoint
CREATE TRIGGER `learnings_changed_au` AFTER UPDATE ON `learnings` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'learnings';
END;
--> statement-breakpoint
CREATE TRIGGER `learnings_changed_ad` AFTER DELETE ON `learnings` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'learnings';
END;
--> statement-breakpoint
CREATE TRIGGER `learning_tech_changed_ai` AFTER INSERT ON `learning_tech` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area IN ('learnings', 'techs');
END;
--> statement-breakpoint
CREATE TRIGGER `learning_tech_changed_ad` AFTER DELETE ON `learning_tech` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area IN ('learnings', 'techs');
END;
--> statement-breakpoint
CREATE TRIGGER `technologies_changed_ai` AFTER INSERT ON `technologies` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'techs';
END;
--> statement-breakpoint
CREATE TRIGGER `technologies_changed_au` AFTER UPDATE ON `technologies` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'techs';
END;
--> statement-breakpoint
CREATE TRIGGER `technologies_changed_ad` AFTER DELETE ON `technologies` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'techs';
END;
--> statement-breakpoint
CREATE TRIGGER `tech_aliases_changed_ai` AFTER INSERT ON `tech_aliases` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'techs';
END;
--> statement-breakpoint
CREATE TRIGGER `tech_aliases_changed_au` AFTER UPDATE ON `tech_aliases` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'techs';
END;
--> statement-breakpoint
CREATE TRIGGER `tech_aliases_changed_ad` AFTER DELETE ON `tech_aliases` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'techs';
END;
--> statement-breakpoint
CREATE TRIGGER `ignored_techs_changed_ai` AFTER INSERT ON `ignored_techs` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'techs';
END;
--> statement-breakpoint
CREATE TRIGGER `ignored_techs_changed_au` AFTER UPDATE ON `ignored_techs` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'techs';
END;
--> statement-breakpoint
CREATE TRIGGER `ignored_techs_changed_ad` AFTER DELETE ON `ignored_techs` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'techs';
END;
--> statement-breakpoint
CREATE TRIGGER `repos_changed_ai` AFTER INSERT ON `repos` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'repos';
END;
--> statement-breakpoint
CREATE TRIGGER `repos_changed_au` AFTER UPDATE ON `repos` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'repos';
END;
--> statement-breakpoint
CREATE TRIGGER `repos_changed_ad` AFTER DELETE ON `repos` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'repos';
END;
--> statement-breakpoint
CREATE TRIGGER `sources_changed_ai` AFTER INSERT ON `sources` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'queue';
END;
--> statement-breakpoint
CREATE TRIGGER `sources_changed_au` AFTER UPDATE ON `sources` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'queue';
END;
--> statement-breakpoint
CREATE TRIGGER `sources_changed_ad` AFTER DELETE ON `sources` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'queue';
END;
--> statement-breakpoint
CREATE TRIGGER `collect_runs_changed_ai` AFTER INSERT ON `collect_runs` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'collect';
END;
--> statement-breakpoint
CREATE TRIGGER `collect_runs_changed_au` AFTER UPDATE ON `collect_runs` BEGIN
  UPDATE change_counters SET version = version + 1 WHERE area = 'collect';
END;
