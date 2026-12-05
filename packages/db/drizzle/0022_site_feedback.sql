CREATE TABLE `site_feedback` (
	`id` int AUTO_INCREMENT NOT NULL,
	`author_id` bigint NOT NULL,
	`author_name` varchar(100) NOT NULL,
	`kind` varchar(8) NOT NULL,
	`page` varchar(255) NOT NULL,
	`text` text NOT NULL,
	`files` text NOT NULL,
	`status` varchar(16) NOT NULL,
	`reply` text,
	`handled_by` bigint,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `site_feedback_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_site_feedback_status` ON `site_feedback` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `ix_site_feedback_author` ON `site_feedback` (`author_id`,`created_at`);