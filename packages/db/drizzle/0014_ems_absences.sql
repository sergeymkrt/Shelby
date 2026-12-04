CREATE TABLE `ems_absence_approvals` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`absence_id` bigint NOT NULL,
	`slot` varchar(8) NOT NULL,
	`actor_id` bigint NOT NULL,
	`at` datetime(3) NOT NULL,
	CONSTRAINT `ems_absence_approvals_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_absence_approvals_slot` UNIQUE(`absence_id`,`slot`),
	CONSTRAINT `uq_ems_absence_approvals_actor` UNIQUE(`absence_id`,`actor_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_absence_events` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`absence_id` bigint NOT NULL,
	`at` datetime(3) NOT NULL,
	`actor_id` bigint,
	`action` varchar(32) NOT NULL,
	`from_status` varchar(16),
	`to_status` varchar(16),
	`comment` varchar(1000),
	CONSTRAINT `ems_absence_events_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_absences` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`subject_id` bigint NOT NULL,
	`subject_name` varchar(100) NOT NULL,
	`static_id` varchar(16),
	`department` varchar(8) NOT NULL DEFAULT '',
	`rank` int,
	`high_staff` boolean NOT NULL DEFAULT false,
	`kind` varchar(8) NOT NULL,
	`starts_at` datetime(3) NOT NULL,
	`ends_at` datetime(3) NOT NULL,
	`original_ends_at` datetime(3),
	`pending_ends_at` datetime(3),
	`reason` text NOT NULL,
	`evidence` mediumtext NOT NULL,
	`status` varchar(16) NOT NULL,
	`decided_by` bigint,
	`decided_at` datetime(3),
	`decision_comment` varchar(1000),
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_absences_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_absence_events_absence` ON `ems_absence_events` (`absence_id`,`id`);--> statement-breakpoint
CREATE INDEX `ix_ems_absences_subject` ON `ems_absences` (`subject_id`,`status`,`starts_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_absences_status` ON `ems_absences` (`status`,`ends_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_absences_starts` ON `ems_absences` (`starts_at`);