CREATE TABLE `ems_outbox` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`kind` varchar(8) NOT NULL,
	`target` bigint NOT NULL,
	`payload` text NOT NULL,
	`status` varchar(8) NOT NULL DEFAULT 'pending',
	`attempts` int NOT NULL DEFAULT 0,
	`next_attempt_at` datetime(3) NOT NULL,
	`locked_until` datetime(3),
	`last_error` varchar(500),
	`dedupe_key` varchar(128),
	`notification_id` bigint,
	`created_at` datetime(3) NOT NULL,
	`sent_at` datetime(3),
	CONSTRAINT `ems_outbox_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_outbox_dedupe` UNIQUE(`dedupe_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `site_content` (
	`page` varchar(128) NOT NULL,
	`key` varchar(64) NOT NULL,
	`value` text NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`updated_at` datetime(3) NOT NULL,
	`updated_by` bigint,
	CONSTRAINT `site_content_pk` PRIMARY KEY(`page`,`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `site_notification_prefs` (
	`discord_id` bigint NOT NULL,
	`reminder` varchar(16) NOT NULL,
	`site` boolean NOT NULL DEFAULT true,
	`discord` boolean NOT NULL DEFAULT true,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `site_notification_prefs_pk` PRIMARY KEY(`discord_id`,`reminder`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `site_notifications` (
	`id` bigint AUTO_INCREMENT NOT NULL,
	`recipient_id` bigint NOT NULL,
	`category` varchar(16) NOT NULL,
	`reminder` varchar(16),
	`title` varchar(200) NOT NULL,
	`body` text NOT NULL,
	`link` varchar(255),
	`dedupe_key` varchar(128),
	`created_at` datetime(3) NOT NULL,
	`read_at` datetime(3),
	CONSTRAINT `site_notifications_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_site_notifications_dedupe` UNIQUE(`recipient_id`,`dedupe_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_outbox_due` ON `ems_outbox` (`status`,`next_attempt_at`);--> statement-breakpoint
CREATE INDEX `ix_site_notifications_recipient` ON `site_notifications` (`recipient_id`,`id`);
