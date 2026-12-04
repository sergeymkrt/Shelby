CREATE TABLE `ems_rank_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`discord_id` bigint NOT NULL,
	`rank_from` int,
	`rank_to` int NOT NULL,
	`audit_url` varchar(500),
	`at` datetime(3) NOT NULL,
	`by` bigint,
	CONSTRAINT `ems_rank_history_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_ranks` (
	`discord_id` bigint NOT NULL,
	`rank` int NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	`updated_by` bigint,
	CONSTRAINT `ems_ranks_discord_id` PRIMARY KEY(`discord_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `ems_submissions` ADD `rank_from` int;--> statement-breakpoint
ALTER TABLE `ems_submissions` ADD `rank_to` int;--> statement-breakpoint
CREATE INDEX `ix_ems_rank_history_member` ON `ems_rank_history` (`discord_id`,`id`);