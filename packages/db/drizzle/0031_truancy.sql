CREATE TABLE `ems_discord_posts` (
	`post_key` varchar(64) NOT NULL,
	`channel_id` bigint NOT NULL,
	`message_id` bigint NOT NULL,
	`outbox_id` bigint NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_discord_posts_post_key` PRIMARY KEY(`post_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_truancy_checks` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`route_id` bigint NOT NULL,
	`route_number` int NOT NULL,
	`points` text NOT NULL,
	`author_id` bigint NOT NULL,
	`author_name` varchar(100) NOT NULL,
	`author_static` varchar(16),
	`starts_at` datetime(3) NOT NULL,
	`status` varchar(16) NOT NULL,
	`cancelled_at` datetime(3),
	`cancelled_by` bigint,
	`finished_at` datetime(3),
	`submitted_at` datetime(3),
	`evidence` mediumtext,
	`statics` text,
	`verification` mediumtext,
	`comment` varchar(1000) NOT NULL DEFAULT '',
	`reviewer_id` bigint,
	`decided_at` datetime(3),
	`reject_reason` varchar(1000),
	`posted_phase` varchar(16),
	`reminded_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_truancy_checks_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_truancy_events` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`check_id` bigint NOT NULL,
	`actor_id` bigint NOT NULL,
	`action` varchar(16) NOT NULL,
	`to_status` varchar(16),
	`comment` varchar(1000),
	`data` mediumtext,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_truancy_events_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_truancy_routes` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`number` int NOT NULL,
	`points` text NOT NULL,
	`created_by` bigint NOT NULL,
	`deleted_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_truancy_routes_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `ems_punishments` ADD `truancy_check_id` bigint;--> statement-breakpoint
CREATE INDEX `ix_ems_truancy_checks_status` ON `ems_truancy_checks` (`status`,`starts_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_truancy_checks_author` ON `ems_truancy_checks` (`author_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_truancy_checks_route` ON `ems_truancy_checks` (`route_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_truancy_events_check` ON `ems_truancy_events` (`check_id`,`id`);--> statement-breakpoint
CREATE INDEX `ix_ems_truancy_routes_number` ON `ems_truancy_routes` (`deleted_at`,`number`);--> statement-breakpoint
CREATE INDEX `ix_ems_punishments_truancy` ON `ems_punishments` (`truancy_check_id`);