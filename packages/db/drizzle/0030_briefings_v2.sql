CREATE TABLE `ems_briefings` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`organizer_id` bigint NOT NULL,
	`organizer_name` varchar(100) NOT NULL,
	`departments` varchar(32) NOT NULL,
	`starts_at` datetime(3) NOT NULL,
	`location` varchar(200) NOT NULL,
	`note` varchar(500) NOT NULL DEFAULT '',
	`with_report` boolean NOT NULL,
	`status` varchar(16) NOT NULL,
	`decided_by` bigint,
	`decided_at` datetime(3),
	`decision_comment` varchar(1000),
	`ended_at` datetime(3),
	`ended_by` bigint,
	`present` text,
	`online` text,
	`absent` text,
	`media` mediumtext NOT NULL,
	`period_from` datetime(3),
	`period_to` datetime(3),
	`due_at` datetime(3),
	`overrun_at` datetime(3),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_briefings_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `ems_punishments` ADD `briefing_id` bigint;--> statement-breakpoint
ALTER TABLE `ems_work_reports` ADD `work_type` varchar(32);--> statement-breakpoint
CREATE INDEX `ix_ems_briefings_status` ON `ems_briefings` (`status`,`starts_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_briefings_organizer` ON `ems_briefings` (`organizer_id`,`starts_at`);