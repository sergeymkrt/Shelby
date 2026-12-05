CREATE TABLE `ems_honor` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`week_key` varchar(10) NOT NULL,
	`department` varchar(8) NOT NULL,
	`user_id` bigint NOT NULL,
	`user_name` varchar(100) NOT NULL,
	`static_id` varchar(16),
	`photo` varchar(200),
	`description` varchar(300) NOT NULL,
	`chosen_by` bigint NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_honor_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_honor_week` UNIQUE(`week_key`,`department`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_premium_overrides` (
	`week_key` varchar(10) NOT NULL,
	`user_id` bigint NOT NULL,
	`action` varchar(8) NOT NULL,
	`reason` varchar(300) NOT NULL,
	`actor_id` bigint NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_premium_overrides_pk` PRIMARY KEY(`week_key`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_premium_weeks` (
	`week_key` varchar(10) NOT NULL,
	`places` text NOT NULL,
	`status` varchar(16) NOT NULL,
	`lines` mediumtext,
	`updated_by` bigint NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	`approved_by` bigint,
	`approved_at` datetime(3),
	CONSTRAINT `ems_premium_weeks_week_key` PRIMARY KEY(`week_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_service_since` (
	`discord_id` bigint NOT NULL,
	`since` datetime(3) NOT NULL,
	`set_by` bigint NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_service_since_discord_id` PRIMARY KEY(`discord_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_honor_department` ON `ems_honor` (`department`,`week_key`);