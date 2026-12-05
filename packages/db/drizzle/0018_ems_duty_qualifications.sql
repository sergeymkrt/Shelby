CREATE TABLE `ems_duties` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`user_name` varchar(100) NOT NULL,
	`department` varchar(8) NOT NULL DEFAULT '',
	`hospital` varchar(16) NOT NULL,
	`kind` varchar(16) NOT NULL,
	`started_at` datetime(3) NOT NULL,
	`ended_at` datetime(3),
	`open_user_id` bigint,
	`auto_closed` boolean NOT NULL DEFAULT false,
	`edited_by` bigint,
	`edited_at` datetime(3),
	`edit_reason` varchar(500),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_duties_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_duties_open` UNIQUE(`open_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_qualifications` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`qualification` varchar(16) NOT NULL,
	`user_id` bigint NOT NULL,
	`user_name` varchar(100) NOT NULL,
	`active_user_id` bigint,
	`link` varchar(300) NOT NULL DEFAULT '',
	`comment` varchar(500) NOT NULL DEFAULT '',
	`granted_by` bigint NOT NULL,
	`granted_at` datetime(3) NOT NULL,
	`revoked_by` bigint,
	`revoked_at` datetime(3),
	`revoke_reason` varchar(500),
	CONSTRAINT `ems_qualifications_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_qualifications_active` UNIQUE(`qualification`,`active_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_duties_user` ON `ems_duties` (`user_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_duties_time` ON `ems_duties` (`started_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_qualifications_user` ON `ems_qualifications` (`user_id`,`granted_at`);