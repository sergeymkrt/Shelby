CREATE TABLE `family_bot_jobs` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`kind` varchar(16) NOT NULL,
	`payload` text NOT NULL,
	`actor_id` bigint,
	`status` varchar(8) NOT NULL DEFAULT 'pending',
	`attempts` int NOT NULL DEFAULT 0,
	`last_error` varchar(500),
	`created_at` datetime(3) NOT NULL,
	`done_at` datetime(3),
	CONSTRAINT `family_bot_jobs_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `family_channels` (
	`channel_id` bigint NOT NULL,
	`name` varchar(100) NOT NULL,
	`type` int NOT NULL DEFAULT 0,
	`position` int NOT NULL DEFAULT 0,
	`parent_name` varchar(100),
	`deleted_at` datetime(3),
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `family_channels_channel_id` PRIMARY KEY(`channel_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `family_member_roles` (
	`discord_id` bigint NOT NULL,
	`role_id` bigint NOT NULL,
	CONSTRAINT `pk_family_member_roles` PRIMARY KEY(`discord_id`,`role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `family_members` (
	`discord_id` bigint NOT NULL,
	`username` varchar(64) NOT NULL,
	`global_name` varchar(64),
	`server_nick` varchar(64),
	`avatar_url` varchar(255),
	`joined_at` datetime(3),
	`left_at` datetime(3),
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `family_members_discord_id` PRIMARY KEY(`discord_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `family_roles` (
	`role_id` bigint NOT NULL,
	`name` varchar(100) NOT NULL,
	`color` int NOT NULL DEFAULT 0,
	`position` int NOT NULL DEFAULT 0,
	`managed` boolean NOT NULL DEFAULT false,
	`assignable` boolean NOT NULL DEFAULT false,
	`deleted_at` datetime(3),
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `family_roles_role_id` PRIMARY KEY(`role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `family_member_roles` ADD CONSTRAINT `fk_family_member_roles_member` FOREIGN KEY (`discord_id`) REFERENCES `family_members`(`discord_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `ix_family_bot_jobs_status` ON `family_bot_jobs` (`status`,`id`);--> statement-breakpoint
CREATE INDEX `idx_family_member_roles_role` ON `family_member_roles` (`role_id`);--> statement-breakpoint
CREATE INDEX `idx_family_members_left` ON `family_members` (`left_at`);