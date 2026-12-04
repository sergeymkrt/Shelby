CREATE TABLE `ems_audit_log` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`at` datetime(3) NOT NULL,
	`actor_id` bigint,
	`action` varchar(64) NOT NULL,
	`object_type` varchar(32) NOT NULL,
	`object_id` varchar(64),
	`old_value` text,
	`new_value` text,
	`summary` varchar(500) NOT NULL DEFAULT '',
	CONSTRAINT `ems_audit_log_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_grants` (
	`id` int AUTO_INCREMENT NOT NULL,
	`subject` varchar(8) NOT NULL,
	`subject_id` bigint NOT NULL,
	`permission` varchar(32) NOT NULL,
	`object` varchar(32) NOT NULL,
	`scope` varchar(16) NOT NULL,
	`department` varchar(8) NOT NULL DEFAULT '',
	`effect` varchar(8) NOT NULL,
	`note` varchar(255) NOT NULL DEFAULT '',
	`created_at` datetime(3) NOT NULL,
	`created_by` bigint,
	CONSTRAINT `ems_grants_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_grants` UNIQUE(`subject`,`subject_id`,`permission`,`object`,`scope`,`department`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_role_map` (
	`id` int AUTO_INCREMENT NOT NULL,
	`discord_role_id` bigint NOT NULL,
	`site_role` varchar(32) NOT NULL,
	`department` varchar(8) NOT NULL DEFAULT '',
	`created_at` datetime(3) NOT NULL,
	`created_by` bigint,
	CONSTRAINT `ems_role_map_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_role_map` UNIQUE(`discord_role_id`,`site_role`,`department`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_audit_at` ON `ems_audit_log` (`at`);--> statement-breakpoint
CREATE INDEX `ix_ems_audit_object` ON `ems_audit_log` (`object_type`,`object_id`);--> statement-breakpoint
CREATE INDEX `ix_ems_audit_actor` ON `ems_audit_log` (`actor_id`);--> statement-breakpoint
INSERT INTO `ems_role_map` (`discord_role_id`, `site_role`, `department`, `created_at`, `created_by`)
SELECT CAST(JSON_UNQUOTE(`value`) AS UNSIGNED), 'employee', '', `updated_at`, `updated_by`
FROM `ems_settings` WHERE `key` = 'employee_role_id' AND JSON_UNQUOTE(`value`) REGEXP '^[0-9]{17,20}$';--> statement-breakpoint
DELETE FROM `ems_settings` WHERE `key` = 'employee_role_id';
