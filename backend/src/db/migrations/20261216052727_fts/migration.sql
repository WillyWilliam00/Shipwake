-- Full-text search: external-content FTS5 tables over tasks and learnings, kept in sync by triggers so that no
-- write path can forget the index. Not expressible in the Drizzle schema, hence this custom migration.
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
