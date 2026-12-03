CREATE TABLE `auth_account` (
	`id` varchar(64) NOT NULL,
	`user_id` varchar(64) NOT NULL,
	`account_id` varchar(191) NOT NULL,
	`provider_id` varchar(64) NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` datetime(3),
	`refresh_token_expires_at` datetime(3),
	`scope` text,
	`password` text,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `auth_account_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_auth_account_provider` UNIQUE(`provider_id`,`account_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `auth_session` (
	`id` varchar(64) NOT NULL,
	`user_id` varchar(64) NOT NULL,
	`token` varchar(191) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`ip_address` varchar(64),
	`user_agent` text,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `auth_session_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_auth_session_token` UNIQUE(`token`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `auth_user` (
	`id` varchar(64) NOT NULL,
	`discord_id` bigint NOT NULL,
	`name` varchar(191) NOT NULL,
	`email` varchar(191) NOT NULL,
	`email_verified` boolean NOT NULL DEFAULT false,
	`image` text,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `auth_user_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_auth_user_discord` UNIQUE(`discord_id`),
	CONSTRAINT `uq_auth_user_email` UNIQUE(`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `auth_verification` (
	`id` varchar(64) NOT NULL,
	`identifier` varchar(191) NOT NULL,
	`value` text NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `auth_verification_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_member_roles` (
	`discord_id` bigint NOT NULL,
	`role_id` bigint NOT NULL,
	CONSTRAINT `pk_ems_member_roles` PRIMARY KEY(`discord_id`,`role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_members` (
	`discord_id` bigint NOT NULL,
	`username` varchar(64) NOT NULL,
	`global_name` varchar(64),
	`server_nick` varchar(64),
	`avatar_url` varchar(255),
	`nick_prefix` varchar(64),
	`first_name` varchar(64),
	`last_name` varchar(64),
	`static_id` varchar(16),
	`nick_issues` varchar(128) NOT NULL DEFAULT '',
	`joined_at` datetime(3),
	`left_at` datetime(3),
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_members_discord_id` PRIMARY KEY(`discord_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_roles` (
	`role_id` bigint NOT NULL,
	`name` varchar(100) NOT NULL,
	`color` int NOT NULL DEFAULT 0,
	`position` int NOT NULL DEFAULT 0,
	`managed` boolean NOT NULL DEFAULT false,
	`deleted_at` datetime(3),
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_roles_role_id` PRIMARY KEY(`role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_settings` (
	`key` varchar(64) NOT NULL,
	`value` text NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	`updated_by` bigint,
	CONSTRAINT `ems_settings_key` PRIMARY KEY(`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `idx_auth_account_user` ON `auth_account` (`user_id`);
--> statement-breakpoint
CREATE INDEX `idx_auth_session_user` ON `auth_session` (`user_id`);
--> statement-breakpoint
CREATE INDEX `idx_auth_verification_identifier` ON `auth_verification` (`identifier`);
--> statement-breakpoint
CREATE INDEX `idx_ems_member_roles_role` ON `ems_member_roles` (`role_id`);
--> statement-breakpoint
CREATE INDEX `idx_ems_members_left` ON `ems_members` (`left_at`);
--> statement-breakpoint
CREATE INDEX `idx_ems_members_static` ON `ems_members` (`static_id`);
--> statement-breakpoint
ALTER TABLE `auth_account` ADD CONSTRAINT `fk_auth_account_user` FOREIGN KEY (`user_id`) REFERENCES `auth_user`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `auth_session` ADD CONSTRAINT `fk_auth_session_user` FOREIGN KEY (`user_id`) REFERENCES `auth_user`(`id`) ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE `ems_member_roles` ADD CONSTRAINT `fk_ems_member_roles_member` FOREIGN KEY (`discord_id`) REFERENCES `ems_members`(`discord_id`) ON DELETE cascade ON UPDATE no action;
