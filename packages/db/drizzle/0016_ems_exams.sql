CREATE TABLE `ems_exams` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`kind` varchar(16) NOT NULL,
	`department` varchar(8) NOT NULL,
	`exam_key` varchar(16) NOT NULL,
	`exam_title` varchar(100) NOT NULL,
	`subject_id` bigint NOT NULL,
	`subject_name` varchar(100) NOT NULL,
	`static_id` varchar(16),
	`subject_department` varchar(8) NOT NULL DEFAULT '',
	`rank` int,
	`note` varchar(500) NOT NULL DEFAULT '',
	`status` varchar(16) NOT NULL,
	`examiner_id` bigint,
	`examiner_name` varchar(100),
	`taken_at` datetime(3),
	`scheduled_at` datetime(3),
	`channel_id` bigint,
	`channel_name` varchar(100),
	`reminded_at` datetime(3),
	`result_at` datetime(3),
	`result_comment` varchar(1000),
	`evidence` mediumtext,
	`cancelled_by` bigint,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_exams_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_exams_status` ON `ems_exams` (`department`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_exams_subject` ON `ems_exams` (`subject_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_exams_examiner` ON `ems_exams` (`examiner_id`,`status`);--> statement-breakpoint
CREATE INDEX `ix_ems_exams_scheduled` ON `ems_exams` (`status`,`scheduled_at`);