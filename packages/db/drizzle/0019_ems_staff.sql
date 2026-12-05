CREATE TABLE `ems_staff_events` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`kind` varchar(16) NOT NULL,
	`user_id` bigint NOT NULL,
	`user_name` varchar(100) NOT NULL,
	`department_from` varchar(8) NOT NULL DEFAULT '',
	`department_to` varchar(8) NOT NULL DEFAULT '',
	`position` varchar(16),
	`submission_id` bigint,
	`audit_link` varchar(500) NOT NULL,
	`note` varchar(500) NOT NULL DEFAULT '',
	`actor_id` bigint NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_staff_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_staff_events_submission` UNIQUE(`submission_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_vacancies` (
	`id` int AUTO_INCREMENT NOT NULL,
	`department` varchar(8) NOT NULL,
	`title` varchar(100) NOT NULL,
	`description` text NOT NULL,
	`created_by` bigint NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`closed_by` bigint,
	`closed_at` datetime(3),
	CONSTRAINT `ems_vacancies_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `ems_forms` ADD `staff_kind` varchar(16);--> statement-breakpoint
ALTER TABLE `ems_submissions` ADD `department` varchar(8);--> statement-breakpoint
ALTER TABLE `ems_submissions` ADD `subject_id` bigint;--> statement-breakpoint
ALTER TABLE `ems_submissions` ADD `subject_name` varchar(100);--> statement-breakpoint
CREATE INDEX `ix_ems_staff_events_user` ON `ems_staff_events` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_staff_events_time` ON `ems_staff_events` (`created_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_vacancies_open` ON `ems_vacancies` (`closed_at`,`department`);