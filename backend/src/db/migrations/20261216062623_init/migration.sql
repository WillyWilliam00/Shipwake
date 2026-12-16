CREATE TABLE `change_counters` (
	`area` text PRIMARY KEY,
	`version` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `collect_runs` (
	`id` integer PRIMARY KEY,
	`status` text DEFAULT 'running' NOT NULL,
	`since` text NOT NULL,
	`started_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')) NOT NULL,
	`finished_at` text,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')) NOT NULL,
	`current` text,
	`repos_done` integer DEFAULT 0 NOT NULL,
	`repos_total` integer DEFAULT 0 NOT NULL,
	`prs` integer DEFAULT 0 NOT NULL,
	`commits` integer DEFAULT 0 NOT NULL,
	`skipped` integer DEFAULT 0 NOT NULL,
	`errors` integer DEFAULT 0 NOT NULL,
	`error` text,
	CONSTRAINT "collect_runs_status" CHECK("status" IN ('running','finished','failed'))
);
--> statement-breakpoint
CREATE TABLE `ignored_techs` (
	`name_norm` text PRIMARY KEY,
	`name` text NOT NULL,
	`tech` text NOT NULL,
	`ignored_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `learning_tech` (
	`learning_id` integer NOT NULL,
	`tech_id` integer NOT NULL,
	CONSTRAINT `learning_tech_pk` PRIMARY KEY(`learning_id`, `tech_id`),
	CONSTRAINT `fk_learning_tech_learning_id_learnings_id_fk` FOREIGN KEY (`learning_id`) REFERENCES `learnings`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_learning_tech_tech_id_technologies_id_fk` FOREIGN KEY (`tech_id`) REFERENCES `technologies`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `learnings` (
	`id` integer PRIMARY KEY,
	`task_id` integer,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`keywords` text DEFAULT '' NOT NULL,
	`techs` text DEFAULT '' NOT NULL,
	`learned_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')) NOT NULL,
	CONSTRAINT `fk_learnings_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE SET NULL,
	CONSTRAINT `learnings_task_title` UNIQUE(`task_id`,`title`)
);
--> statement-breakpoint
CREATE TABLE `meta` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `repos` (
	`name` text COLLATE NOCASE PRIMARY KEY,
	`state` text DEFAULT 'pending-approval' NOT NULL,
	`first_seen_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')) NOT NULL,
	`decided_at` text,
	CONSTRAINT "repos_state" CHECK("state" IN ('approved','excluded','pending-approval'))
);
--> statement-breakpoint
CREATE TABLE `sources` (
	`id` integer PRIMARY KEY,
	`repo` text NOT NULL,
	`kind` text NOT NULL,
	`ref` text NOT NULL,
	`branch` text,
	`url` text,
	`title` text,
	`merged_at` text,
	`additions` integer,
	`deletions` integer,
	`state` text DEFAULT 'pending' NOT NULL,
	`note` text,
	`collected_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')) NOT NULL,
	`recorded_at` text,
	CONSTRAINT `sources_repo_kind_ref` UNIQUE(`repo`,`kind`,`ref`),
	CONSTRAINT "sources_kind" CHECK("kind" IN ('pr','commit')),
	CONSTRAINT "sources_state" CHECK("state" IN ('pending','done','skipped'))
);
--> statement-breakpoint
CREATE TABLE `task_sources` (
	`task_id` integer NOT NULL,
	`source_id` integer NOT NULL,
	CONSTRAINT `task_sources_pk` PRIMARY KEY(`task_id`, `source_id`),
	CONSTRAINT `fk_task_sources_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_task_sources_source_id_sources_id_fk` FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `task_tech` (
	`task_id` integer NOT NULL,
	`tech_id` integer NOT NULL,
	CONSTRAINT `task_tech_pk` PRIMARY KEY(`task_id`, `tech_id`),
	CONSTRAINT `fk_task_tech_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_task_tech_tech_id_technologies_id_fk` FOREIGN KEY (`tech_id`) REFERENCES `technologies`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` integer PRIMARY KEY,
	`repo` text NOT NULL,
	`key` text NOT NULL,
	`ticket` text,
	`title` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`problem` text DEFAULT '' NOT NULL,
	`solution` text DEFAULT '' NOT NULL,
	`keywords` text DEFAULT '' NOT NULL,
	`techs` text DEFAULT '' NOT NULL,
	`first_at` text,
	`last_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')) NOT NULL,
	CONSTRAINT `tasks_repo_key` UNIQUE(`repo`,`key`)
);
--> statement-breakpoint
CREATE TABLE `tech_aliases` (
	`alias_norm` text PRIMARY KEY,
	`alias` text NOT NULL,
	`tech_id` integer NOT NULL,
	CONSTRAINT `fk_tech_aliases_tech_id_technologies_id_fk` FOREIGN KEY (`tech_id`) REFERENCES `technologies`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `technologies` (
	`id` integer PRIMARY KEY,
	`name` text COLLATE NOCASE NOT NULL UNIQUE,
	`kind` text DEFAULT 'tool' NOT NULL,
	`parent_id` integer,
	`is_new` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')) NOT NULL,
	CONSTRAINT `fk_technologies_parent_id_technologies_id_fk` FOREIGN KEY (`parent_id`) REFERENCES `technologies`(`id`) ON DELETE SET NULL,
	CONSTRAINT "technologies_kind" CHECK("kind" IN ('language','framework','platform','service','tool','library'))
);
--> statement-breakpoint
CREATE INDEX `ignored_techs_tech` ON `ignored_techs` (`tech`);--> statement-breakpoint
CREATE INDEX `learning_tech_tech` ON `learning_tech` (`tech_id`);--> statement-breakpoint
CREATE INDEX `learnings_learned_at` ON `learnings` (`learned_at`);--> statement-breakpoint
CREATE INDEX `sources_state` ON `sources` (`state`);--> statement-breakpoint
CREATE INDEX `sources_recorded_at` ON `sources` (`recorded_at`);--> statement-breakpoint
CREATE INDEX `task_sources_source` ON `task_sources` (`source_id`);--> statement-breakpoint
CREATE INDEX `task_tech_tech` ON `task_tech` (`tech_id`);--> statement-breakpoint
CREATE INDEX `tasks_last_at` ON `tasks` (`last_at`);--> statement-breakpoint
CREATE INDEX `tech_aliases_tech` ON `tech_aliases` (`tech_id`);