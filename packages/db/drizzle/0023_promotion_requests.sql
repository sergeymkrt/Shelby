CREATE TABLE `promotion_requests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`old_nick` text,
	`new_nick` text NOT NULL,
	`screenshot_name` varchar(64),
	`status` varchar(16) NOT NULL DEFAULT 'PENDING',
	`channel_id` bigint,
	`message_id` bigint,
	`given_roles` text,
	`reviewed_by` bigint,
	`review_comment` text,
	`reviewed_at` varchar(40),
	`created_at` varchar(40) NOT NULL,
	CONSTRAINT `promotion_requests_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `idx_promotion_requests_user` ON `promotion_requests` (`user_id`,`status`);