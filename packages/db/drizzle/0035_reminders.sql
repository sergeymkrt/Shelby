CREATE TABLE `reminders` (
	`id` int AUTO_INCREMENT NOT NULL,
	`title` varchar(256) NOT NULL,
	`text` text NOT NULL,
	`color` int,
	`target` varchar(8) NOT NULL,
	`channel_id` bigint,
	`user_id` bigint,
	`mention_roles` text,
	`mention_users` text,
	`schedule` text NOT NULL,
	`enabled` int NOT NULL DEFAULT 1,
	`next_at` varchar(32),
	`last_sent_at` varchar(32),
	`last_error` varchar(500),
	`sent_count` int NOT NULL DEFAULT 0,
	`created_by` bigint NOT NULL,
	`created_at` varchar(32) NOT NULL,
	`updated_at` varchar(32) NOT NULL,
	CONSTRAINT `reminders_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_reminders_next` ON `reminders` (`enabled`,`next_at`);