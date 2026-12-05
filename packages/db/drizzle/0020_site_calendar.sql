CREATE TABLE `site_calendar_events` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`title` varchar(100) NOT NULL,
	`description` text NOT NULL,
	`location` varchar(100) NOT NULL DEFAULT '',
	`starts_at` datetime(3) NOT NULL,
	`ends_at` datetime(3) NOT NULL,
	`repeat_weekly` boolean NOT NULL DEFAULT false,
	`repeat_until` datetime(3),
	`scope` varchar(16) NOT NULL,
	`department` varchar(8) NOT NULL DEFAULT '',
	`status` varchar(16) NOT NULL,
	`author_id` bigint NOT NULL,
	`author_name` varchar(100) NOT NULL,
	`decided_by` bigint,
	`decided_at` datetime(3),
	`decision_comment` varchar(500),
	`cancelled_by` bigint,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `site_calendar_events_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `site_calendar_reminders` (
	`event_id` bigint NOT NULL,
	`user_id` bigint NOT NULL,
	`minutes` int NOT NULL,
	CONSTRAINT `site_calendar_reminders_pk` PRIMARY KEY(`event_id`,`user_id`,`minutes`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `site_calendar_rsvps` (
	`event_id` bigint NOT NULL,
	`user_id` bigint NOT NULL,
	`user_name` varchar(100) NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `site_calendar_rsvps_pk` PRIMARY KEY(`event_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_site_calendar_events_time` ON `site_calendar_events` (`status`,`starts_at`);--> statement-breakpoint
CREATE INDEX `ix_site_calendar_events_author` ON `site_calendar_events` (`author_id`,`status`);--> statement-breakpoint
CREATE INDEX `ix_site_calendar_reminders_user` ON `site_calendar_reminders` (`user_id`);--> statement-breakpoint
CREATE INDEX `ix_site_calendar_rsvps_user` ON `site_calendar_rsvps` (`user_id`);