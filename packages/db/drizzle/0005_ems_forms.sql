CREATE TABLE `ems_channels` (
	`channel_id` bigint NOT NULL,
	`name` varchar(100) NOT NULL,
	`type` int NOT NULL DEFAULT 0,
	`position` int NOT NULL DEFAULT 0,
	`parent_name` varchar(100),
	`deleted_at` datetime(3),
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_channels_channel_id` PRIMARY KEY(`channel_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_form_drafts` (
	`form_id` int NOT NULL,
	`author_id` bigint NOT NULL,
	`answers` mediumtext NOT NULL,
	`parent_id` bigint,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_form_drafts_pk` PRIMARY KEY(`form_id`,`author_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_form_versions` (
	`form_id` int NOT NULL,
	`version` int NOT NULL,
	`title` varchar(200) NOT NULL,
	`schema` text NOT NULL,
	`published_at` datetime(3) NOT NULL,
	`published_by` bigint,
	CONSTRAINT `ems_form_versions_pk` PRIMARY KEY(`form_id`,`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_forms` (
	`id` int AUTO_INCREMENT NOT NULL,
	`slug` varchar(64) NOT NULL,
	`title` varchar(200) NOT NULL,
	`description` text NOT NULL,
	`department` varchar(8) NOT NULL DEFAULT '',
	`audience` varchar(16) NOT NULL DEFAULT 'ems',
	`rights_object` varchar(16) NOT NULL DEFAULT 'forms',
	`report_kind` varchar(16),
	`anonymous` boolean NOT NULL DEFAULT false,
	`channel_id` bigint,
	`draft` text NOT NULL,
	`draft_revision` int NOT NULL DEFAULT 1,
	`published_version` int,
	`archived_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`created_by` bigint,
	`updated_at` datetime(3) NOT NULL,
	`updated_by` bigint,
	CONSTRAINT `ems_forms_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_forms_slug` UNIQUE(`slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_media` (
	`key` varchar(64) NOT NULL,
	`owner_id` bigint NOT NULL,
	`kind` varchar(8) NOT NULL,
	`mime` varchar(32) NOT NULL,
	`size` int NOT NULL,
	`submission_id` bigint,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_media_key` PRIMARY KEY(`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_submission_events` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`submission_id` bigint NOT NULL,
	`at` datetime(3) NOT NULL,
	`actor_id` bigint,
	`action` varchar(16) NOT NULL,
	`from_status` varchar(12),
	`to_status` varchar(12) NOT NULL,
	`comment` varchar(1000),
	`previous` mediumtext,
	CONSTRAINT `ems_submission_events_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_submissions` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`form_id` int NOT NULL,
	`form_version` int NOT NULL,
	`author_id` bigint NOT NULL,
	`author_name` varchar(100),
	`static_id` varchar(16),
	`answers` mediumtext NOT NULL,
	`status` varchar(12) NOT NULL,
	`token` varchar(32) NOT NULL,
	`submit_key` varchar(64) NOT NULL,
	`parent_id` bigint,
	`reviewer_id` bigint,
	`taken_at` datetime(3),
	`decided_at` datetime(3),
	`decision_comment` varchar(1000),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_submissions_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_submissions_token` UNIQUE(`token`),
	CONSTRAINT `uq_ems_submissions_submit_key` UNIQUE(`submit_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_media_owner` ON `ems_media` (`owner_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_media_submission` ON `ems_media` (`submission_id`);--> statement-breakpoint
CREATE INDEX `ix_ems_submission_events_submission` ON `ems_submission_events` (`submission_id`,`id`);--> statement-breakpoint
CREATE INDEX `ix_ems_submissions_author` ON `ems_submissions` (`author_id`,`id`);--> statement-breakpoint
CREATE INDEX `ix_ems_submissions_form_status` ON `ems_submissions` (`form_id`,`status`);