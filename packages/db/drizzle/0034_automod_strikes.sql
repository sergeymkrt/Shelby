CREATE TABLE `automod_strikes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`filter` varchar(24) NOT NULL,
	`reason` varchar(500) NOT NULL,
	`step` int,
	`reset` int NOT NULL DEFAULT 0,
	`created_at` varchar(40) NOT NULL,
	CONSTRAINT `automod_strikes_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_automod_strikes_user` ON `automod_strikes` (`user_id`,`reset`);