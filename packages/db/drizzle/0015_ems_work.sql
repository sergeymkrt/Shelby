CREATE TABLE `ems_work_reports` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`kind` varchar(16) NOT NULL,
	`request_id` bigint,
	`author_id` bigint NOT NULL,
	`author_name` varchar(100) NOT NULL,
	`static_id` varchar(16),
	`department` varchar(8) NOT NULL DEFAULT '',
	`rank` int,
	`organizer_id` bigint NOT NULL,
	`organizer_name` varchar(100) NOT NULL,
	`period_from` datetime(3) NOT NULL,
	`period_to` datetime(3) NOT NULL,
	`work` text NOT NULL,
	`evidence` mediumtext NOT NULL,
	`status` varchar(16) NOT NULL,
	`late` boolean NOT NULL DEFAULT false,
	`taken_by` bigint,
	`taken_at` datetime(3),
	`decided_by` bigint,
	`decided_at` datetime(3),
	`decision_comment` varchar(1000),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_work_reports_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_work_reports_request` UNIQUE(`request_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_work_requests` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`subject_id` bigint NOT NULL,
	`subject_name` varchar(100) NOT NULL,
	`static_id` varchar(16),
	`department` varchar(8) NOT NULL DEFAULT '',
	`initiator_id` bigint NOT NULL,
	`initiator_name` varchar(100) NOT NULL,
	`period_from` datetime(3) NOT NULL,
	`period_to` datetime(3) NOT NULL,
	`note` varchar(1000) NOT NULL DEFAULT '',
	`due_at` datetime(3) NOT NULL,
	`status` varchar(16) NOT NULL,
	`report_id` bigint,
	`overdue_at` datetime(3),
	`cancelled_by` bigint,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_work_requests_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_work_reports_status` ON `ems_work_reports` (`kind`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_work_reports_author` ON `ems_work_reports` (`author_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_work_reports_organizer` ON `ems_work_reports` (`organizer_id`,`status`);--> statement-breakpoint
CREATE INDEX `ix_ems_work_requests_subject` ON `ems_work_requests` (`subject_id`,`status`);--> statement-breakpoint
CREATE INDEX `ix_ems_work_requests_due` ON `ems_work_requests` (`status`,`due_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_work_requests_initiator` ON `ems_work_requests` (`initiator_id`,`created_at`);