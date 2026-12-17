CREATE TABLE `blackjack_tables` (
	`id` int AUTO_INCREMENT NOT NULL,
	`channel_id` bigint NOT NULL,
	`message_id` bigint,
	`host_id` bigint NOT NULL,
	`status` varchar(16) NOT NULL,
	`state` text NOT NULL,
	`deadline_at` varchar(32),
	`created_at` varchar(32) NOT NULL,
	`updated_at` varchar(32) NOT NULL,
	CONSTRAINT `blackjack_tables_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `scoin_accounts` (
	`user_id` bigint NOT NULL,
	`balance` int NOT NULL,
	`last_game_at` varchar(32),
	`created_at` varchar(32) NOT NULL,
	`updated_at` varchar(32) NOT NULL,
	CONSTRAINT `scoin_accounts_user_id` PRIMARY KEY(`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `scoin_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`delta` int NOT NULL,
	`balance_after` int NOT NULL,
	`kind` varchar(16) NOT NULL,
	`note` varchar(500),
	`actor_id` bigint,
	`created_at` varchar(32) NOT NULL,
	CONSTRAINT `scoin_history_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_blackjack_tables_status` ON `blackjack_tables` (`status`);--> statement-breakpoint
CREATE INDEX `ix_scoin_history_user` ON `scoin_history` (`user_id`,`id`);