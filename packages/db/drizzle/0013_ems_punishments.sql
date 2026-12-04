CREATE TABLE `ems_punishment_events` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`punishment_id` bigint NOT NULL,
	`at` datetime(3) NOT NULL,
	`actor_id` bigint,
	`action` varchar(32) NOT NULL,
	`from_status` varchar(16),
	`to_status` varchar(16),
	`comment` varchar(1000),
	`data` mediumtext,
	CONSTRAINT `ems_punishment_events_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_punishment_requests` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`punishment_id` bigint NOT NULL,
	`kind` varchar(8) NOT NULL,
	`author_id` bigint NOT NULL,
	`body` text NOT NULL,
	`evidence` mediumtext NOT NULL,
	`status` varchar(16) NOT NULL,
	`pending_key` varchar(32),
	`reviewer_id` bigint,
	`decided_at` datetime(3),
	`comment` varchar(1000),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_punishment_requests_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_punishment_requests_pending` UNIQUE(`pending_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_punishments` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`subject_id` bigint,
	`subject_name` varchar(100) NOT NULL,
	`static_id` varchar(16),
	`department` varchar(8) NOT NULL DEFAULT '',
	`track` varchar(8) NOT NULL,
	`kind` varchar(16) NOT NULL,
	`article_id` int,
	`article_number` varchar(16) NOT NULL DEFAULT '',
	`reason` text NOT NULL,
	`evidence` mediumtext NOT NULL,
	`status` varchar(16) NOT NULL,
	`author_id` bigint NOT NULL,
	`decided_by` bigint,
	`decided_at` datetime(3),
	`decision_comment` varchar(1000),
	`activated_at` datetime(3),
	`step` int,
	`step_limit` int,
	`final` boolean NOT NULL DEFAULT false,
	`due_at` datetime(3),
	`overdue_at` datetime(3),
	`closed_at` datetime(3),
	`closed_by` bigint,
	`close_comment` varchar(1000),
	`rules_version` int,
	`batch_key` varchar(32),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_punishments_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_punishments_batch` UNIQUE(`batch_key`,`subject_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_punishment_events_punishment` ON `ems_punishment_events` (`punishment_id`,`id`);--> statement-breakpoint
CREATE INDEX `ix_ems_punishment_requests_punishment` ON `ems_punishment_requests` (`punishment_id`,`id`);--> statement-breakpoint
CREATE INDEX `ix_ems_punishment_requests_status` ON `ems_punishment_requests` (`status`,`id`);--> statement-breakpoint
CREATE INDEX `ix_ems_punishments_subject` ON `ems_punishments` (`subject_id`,`status`);--> statement-breakpoint
CREATE INDEX `ix_ems_punishments_status` ON `ems_punishments` (`status`,`id`);--> statement-breakpoint
CREATE INDEX `ix_ems_punishments_due` ON `ems_punishments` (`status`,`due_at`);