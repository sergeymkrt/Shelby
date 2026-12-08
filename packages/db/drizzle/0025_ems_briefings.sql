CREATE TABLE `ems_briefings` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`title` varchar(200) NOT NULL,
	`held_at` datetime(3) NOT NULL,
	`organizer_id` bigint NOT NULL,
	`organizer_name` varchar(100) NOT NULL,
	`participants` text NOT NULL,
	`note` varchar(1000) NOT NULL DEFAULT '',
	`period_from` datetime(3),
	`period_to` datetime(3),
	`due_at` datetime(3),
	`cancelled_at` datetime(3),
	`cancelled_by` bigint,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_briefings_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `ems_work_requests` ADD `briefing_id` bigint;--> statement-breakpoint
CREATE INDEX `ix_ems_briefings_organizer` ON `ems_briefings` (`organizer_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_work_requests_briefing` ON `ems_work_requests` (`briefing_id`);