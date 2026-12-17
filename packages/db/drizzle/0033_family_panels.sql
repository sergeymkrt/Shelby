CREATE TABLE `family_panels` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`kind` varchar(24) NOT NULL,
	`channel_id` bigint,
	`message_id` bigint,
	`url` varchar(200),
	`state` varchar(8) NOT NULL,
	`detail` varchar(500),
	`preview` text,
	`checked_at` datetime(3) NOT NULL,
	CONSTRAINT `family_panels_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `family_bot_jobs` ADD `result` text;--> statement-breakpoint
CREATE INDEX `ix_family_panels_kind` ON `family_panels` (`kind`);