CREATE TABLE `ems_submission_rating_events` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`submission_id` bigint NOT NULL,
	`item` varchar(200) NOT NULL,
	`verdict` varchar(4) NOT NULL,
	`previous` varchar(4),
	`reason` varchar(300),
	`actor_id` bigint NOT NULL,
	`at` datetime(3) NOT NULL,
	CONSTRAINT `ems_submission_rating_events_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_submission_ratings` (
	`submission_id` bigint NOT NULL,
	`item` varchar(200) NOT NULL,
	`verdict` varchar(4) NOT NULL,
	`reviewer_id` bigint NOT NULL,
	`at` datetime(3) NOT NULL,
	CONSTRAINT `ems_submission_ratings_pk` PRIMARY KEY(`submission_id`,`item`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `ems_submissions` ADD `late` boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `ix_ems_submission_rating_events_submission` ON `ems_submission_rating_events` (`submission_id`,`id`);