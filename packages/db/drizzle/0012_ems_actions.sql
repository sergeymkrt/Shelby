CREATE TABLE `ems_actions` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`actor_id` bigint NOT NULL,
	`kind` varchar(32) NOT NULL,
	`object_key` varchar(64) NOT NULL,
	`result` varchar(16) NOT NULL,
	`subject_id` bigint,
	`department` varchar(8) NOT NULL DEFAULT '',
	`summary` varchar(300) NOT NULL,
	`link` varchar(300),
	`at` datetime(3) NOT NULL,
	`cancelled_at` datetime(3),
	`cancelled_by` bigint,
	`cancel_reason` varchar(1000),
	CONSTRAINT `ems_actions_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_actions_object` UNIQUE(`actor_id`,`kind`,`object_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_actions_actor_at` ON `ems_actions` (`actor_id`,`at`);--> statement-breakpoint
CREATE INDEX `ix_ems_actions_object` ON `ems_actions` (`object_key`);