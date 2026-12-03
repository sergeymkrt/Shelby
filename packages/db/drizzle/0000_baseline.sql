-- Начальная схема: база старого бота после миграций Alembic до 0013_transport.
-- На базе старого бота не выполняется, а только помечается применённой (scripts/migrate.ts).
-- Правки к выводу drizzle-kit: ENGINE и collation таблиц как в старой базе; индексы раньше внешних ключей,
-- иначе MySQL создал бы для ключа свой индекс с именем ключа.
CREATE TABLE `applications` (
	`id` int AUTO_INCREMENT NOT NULL,
	`discord_id` bigint NOT NULL,
	`username` text,
	`global_name` text,
	`thread_id` bigint,
	`message_id` bigint,
	`status` varchar(32) NOT NULL DEFAULT 'draft',
	`claimed_by` bigint,
	`accepted_by` bigint,
	`rejected_by` bigint,
	`reject_reason` text,
	`age` int,
	`faction` text,
	`real_name` text,
	`static` text,
	`in_game_nick` text,
	`source` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`birthday` text,
	CONSTRAINT `applications_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `blacklist` (
	`id` int AUTO_INCREMENT NOT NULL,
	`static` varchar(64),
	`discord_id` bigint,
	`reason` text NOT NULL,
	`evidence` text,
	`active` int NOT NULL DEFAULT 1,
	`added_by` bigint NOT NULL,
	`created_at` text NOT NULL,
	`updated_by` bigint,
	`updated_at` text,
	`removed_by` bigint,
	`removed_at` text,
	`remove_reason` text,
	CONSTRAINT `blacklist_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `bp_help_tickets` (
	`id` int AUTO_INCREMENT NOT NULL,
	`author_id` bigint NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`channel_id` bigint,
	`message_id` bigint,
	`status` varchar(16) NOT NULL DEFAULT 'OPEN',
	`closed_by` bigint,
	`closed_at` varchar(40),
	`created_at` varchar(40) NOT NULL,
	CONSTRAINT `bp_help_tickets_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `case_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`action` text NOT NULL,
	`old_value` text,
	`new_value` text,
	`author_id` bigint,
	`reason` text,
	`created_at` text NOT NULL,
	CONSTRAINT `case_history_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `case_notes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`author_id` bigint NOT NULL,
	`note` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `case_notes_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `change_requests` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`kind` varchar(16) NOT NULL,
	`old_value` text,
	`new_value` text NOT NULL,
	`reason` text,
	`status` varchar(16) NOT NULL DEFAULT 'PENDING',
	`channel_id` bigint,
	`message_id` bigint,
	`reviewed_by` bigint,
	`review_comment` text,
	`reviewed_at` varchar(40),
	`created_at` varchar(40) NOT NULL,
	CONSTRAINT `change_requests_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `contract_categories` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(100) NOT NULL,
	`emoji` text,
	`position` int NOT NULL DEFAULT 0,
	`is_active` int NOT NULL DEFAULT 1,
	`report_channel_id` bigint,
	`created_at` text NOT NULL,
	CONSTRAINT `contract_categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `name` UNIQUE(`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `contract_notify_prefs` (
	`member_id` bigint NOT NULL,
	`delivery` varchar(16) NOT NULL,
	`events` varchar(64) NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT `contract_notify_prefs_member_id` PRIMARY KEY(`member_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `contract_options` (
	`id` int AUTO_INCREMENT NOT NULL,
	`category_id` int NOT NULL,
	`name` varchar(100) NOT NULL,
	`price` int NOT NULL,
	`emoji` text,
	`position` int NOT NULL DEFAULT 0,
	`is_active` int NOT NULL DEFAULT 1,
	`pricing` varchar(16) NOT NULL DEFAULT 'FIXED',
	`unit` text,
	`allow_fractional` int NOT NULL DEFAULT 0,
	`alt_unit_label` text,
	`alt_unit_factor` float,
	`min_quantity` float,
	`max_quantity` float,
	`created_at` text NOT NULL,
	CONSTRAINT `contract_options_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_contract_options_category_name` UNIQUE(`category_id`,`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `contract_panels` (
	`message_id` bigint NOT NULL,
	`channel_id` bigint NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `contract_panels_message_id` PRIMARY KEY(`message_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `contract_payouts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`actor_id` bigint NOT NULL,
	`approved_count` int NOT NULL,
	`rejected_count` int NOT NULL,
	`recipient_count` int NOT NULL,
	`total_amount` int NOT NULL,
	`file_name` text,
	`file_content` text,
	`created_at` text NOT NULL,
	CONSTRAINT `contract_payouts_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `contract_reports` (
	`id` int AUTO_INCREMENT NOT NULL,
	`category_id` int NOT NULL,
	`option_id` int NOT NULL,
	`member_id` bigint NOT NULL,
	`static_id` text NOT NULL,
	`quantity` float NOT NULL,
	`unit_price` int NOT NULL,
	`total_amount` int NOT NULL,
	`category_name` text NOT NULL,
	`option_name` text NOT NULL,
	`unit` text,
	`image_url` text,
	`channel_id` bigint,
	`message_id` bigint,
	`status` varchar(16) NOT NULL DEFAULT 'PENDING',
	`reject_reason` text,
	`paid` int NOT NULL DEFAULT 0,
	`payout_id` int,
	`reviewed_by` bigint,
	`reviewed_at` text,
	`created_at` varchar(40) NOT NULL,
	`image_key` text,
	CONSTRAINT `contract_reports_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `contract_role_bindings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`category_id` int NOT NULL DEFAULT 0,
	`role_id` bigint NOT NULL,
	`mention` int NOT NULL DEFAULT 1,
	`can_review` int NOT NULL DEFAULT 1,
	`can_payout` int NOT NULL DEFAULT 1,
	`can_catalog` int NOT NULL DEFAULT 0,
	`can_settings` int NOT NULL DEFAULT 0,
	`updated_by` bigint,
	`created_at` text NOT NULL,
	CONSTRAINT `contract_role_bindings_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_contract_role_bindings_category_role` UNIQUE(`category_id`,`role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `game_events` (
	`id` int AUTO_INCREMENT NOT NULL,
	`game_id` int,
	`game_name` text NOT NULL,
	`image_url` text,
	`role_id` bigint,
	`author_id` bigint NOT NULL,
	`channel_id` bigint NOT NULL,
	`message_id` bigint,
	`starts_at` varchar(40) NOT NULL,
	`extra` text,
	`status` varchar(16) NOT NULL DEFAULT 'SCHEDULED',
	`created_at` text NOT NULL,
	`finished_at` varchar(40),
	`notice_ids` text,
	CONSTRAINT `game_events_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `game_participants` (
	`event_id` int NOT NULL,
	`user_id` bigint NOT NULL,
	`joined_at` varchar(40) NOT NULL,
	CONSTRAINT `game_participants_event_id_user_id_pk` PRIMARY KEY(`event_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `games` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(100) NOT NULL,
	`image_url` text,
	`role_id` bigint,
	`channel_id` bigint,
	`created_at` text NOT NULL,
	CONSTRAINT `games_id` PRIMARY KEY(`id`),
	CONSTRAINT `name` UNIQUE(`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `logs` (
	`id` int AUTO_INCREMENT NOT NULL,
	`category` text NOT NULL,
	`action` text NOT NULL,
	`user_id` bigint,
	`actor_id` bigint,
	`target_id` bigint,
	`message` text,
	`metadata` text,
	`jump_link` text,
	`created_at` text NOT NULL,
	CONSTRAINT `logs_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `nick_exceptions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`allowed_nick` text NOT NULL,
	`reason` text,
	`created_by` bigint,
	`created_at` text NOT NULL,
	CONSTRAINT `nick_exceptions_id` PRIMARY KEY(`id`),
	CONSTRAINT `user_id` UNIQUE(`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `nickname_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`old_nick` text,
	`new_nick` text,
	`auto_restored` int DEFAULT 0,
	`reason` text,
	`created_at` text NOT NULL,
	CONSTRAINT `nickname_history_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `points_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`author_id` bigint NOT NULL,
	`amount` int NOT NULL,
	`balance_after` int NOT NULL,
	`reason` text,
	`created_at` text NOT NULL,
	CONSTRAINT `points_history_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `reaction_role_items` (
	`id` int AUTO_INCREMENT NOT NULL,
	`panel_id` int NOT NULL,
	`role_id` bigint NOT NULL,
	`emoji` text,
	`label` text,
	`position` int NOT NULL DEFAULT 0,
	CONSTRAINT `reaction_role_items_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_reaction_role_items_panel_role` UNIQUE(`panel_id`,`role_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `reaction_role_panels` (
	`id` int AUTO_INCREMENT NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`mode` varchar(16) NOT NULL DEFAULT 'BUTTONS',
	`channel_id` bigint,
	`message_id` bigint,
	`created_by` bigint,
	`created_at` text NOT NULL,
	CONSTRAINT `reaction_role_panels_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` varchar(191) NOT NULL,
	`value` text NOT NULL,
	`updated_at` text,
	`updated_by` bigint,
	CONSTRAINT `settings_key` PRIMARY KEY(`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `suggestion_votes` (
	`suggestion_id` int NOT NULL,
	`user_id` bigint NOT NULL,
	`vote` int NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `suggestion_votes_suggestion_id_user_id_pk` PRIMARY KEY(`suggestion_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `suggestions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`author_id` bigint NOT NULL,
	`title` text NOT NULL,
	`text` text NOT NULL,
	`channel_id` bigint,
	`message_id` bigint,
	`status` varchar(16) NOT NULL DEFAULT 'OPEN',
	`decided_by` bigint,
	`decided_at` text,
	`decision_comment` text,
	`created_at` text NOT NULL,
	CONSTRAINT `suggestions_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` int AUTO_INCREMENT NOT NULL,
	`title` text NOT NULL,
	`description` text,
	`priority` int NOT NULL,
	`author_id` bigint NOT NULL,
	`assignee_role_id` bigint,
	`assignee_user_id` bigint,
	`channel_id` bigint,
	`message_id` bigint,
	`status` varchar(16) NOT NULL DEFAULT 'OPEN',
	`taken_by` bigint,
	`taken_at` varchar(40),
	`completed_at` varchar(40),
	`created_at` varchar(40) NOT NULL,
	`assignee_role_ids` text,
	CONSTRAINT `tasks_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `temp_voice_channels` (
	`channel_id` bigint NOT NULL,
	`owner_id` bigint NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `temp_voice_channels_channel_id` PRIMARY KEY(`channel_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `users` (
	`discord_id` bigint NOT NULL,
	`username` text,
	`global_name` text,
	`faction` text,
	`real_name` text,
	`age` int,
	`static` text,
	`in_game_nick` text,
	`source` text,
	`status` varchar(32) DEFAULT 'none',
	`points` int DEFAULT 100,
	`accepted_by` bigint,
	`verified_by` bigint,
	`joined_at` text,
	`left_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`birthday` text,
	CONSTRAINT `users_discord_id` PRIMARY KEY(`discord_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `vehicle_bookings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`vehicle_id` int NOT NULL,
	`user_id` bigint NOT NULL,
	`started_at` varchar(40) NOT NULL,
	`ends_at` varchar(40) NOT NULL,
	`reminded` int NOT NULL DEFAULT 0,
	`released_at` varchar(40),
	`released_by` bigint,
	`release_reason` varchar(16),
	CONSTRAINT `vehicle_bookings_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `vehicles` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` text NOT NULL,
	`kind` text,
	`plate` text,
	`role_ids` text,
	`status` varchar(16) NOT NULL DEFAULT 'ACTIVE',
	`booking_id` int,
	`created_at` varchar(40) NOT NULL,
	CONSTRAINT `vehicles_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `warnings` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` bigint NOT NULL,
	`author_id` bigint NOT NULL,
	`reason` text NOT NULL,
	`active` int DEFAULT 1,
	`created_at` text NOT NULL,
	`removed_at` text,
	`removed_by` bigint,
	`remove_reason` text,
	`expires_at` varchar(40),
	`evidence` text,
	CONSTRAINT `warnings_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `idx_applications_user` ON `applications` (`discord_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_applications_thread` ON `applications` (`thread_id`);--> statement-breakpoint
CREATE INDEX `idx_blacklist_discord` ON `blacklist` (`discord_id`,`active`);--> statement-breakpoint
CREATE INDEX `idx_blacklist_static` ON `blacklist` (`static`,`active`);--> statement-breakpoint
CREATE INDEX `idx_bp_help_channel` ON `bp_help_tickets` (`channel_id`);--> statement-breakpoint
CREATE INDEX `idx_bp_help_created` ON `bp_help_tickets` (`created_at`);--> statement-breakpoint
CREATE INDEX `idx_case_history_user` ON `case_history` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_case_notes_user` ON `case_notes` (`user_id`);--> statement-breakpoint
CREATE INDEX `idx_change_requests_user` ON `change_requests` (`user_id`,`kind`,`status`);--> statement-breakpoint
CREATE INDEX `ix_contract_options_category_id` ON `contract_options` (`category_id`);--> statement-breakpoint
CREATE INDEX `idx_contract_reports_status` ON `contract_reports` (`status`,`paid`);--> statement-breakpoint
CREATE INDEX `idx_contract_reports_member` ON `contract_reports` (`member_id`);--> statement-breakpoint
CREATE INDEX `idx_contract_reports_created` ON `contract_reports` (`created_at`);--> statement-breakpoint
CREATE INDEX `category_id` ON `contract_reports` (`category_id`);--> statement-breakpoint
CREATE INDEX `option_id` ON `contract_reports` (`option_id`);--> statement-breakpoint
CREATE INDEX `payout_id` ON `contract_reports` (`payout_id`);--> statement-breakpoint
CREATE INDEX `idx_game_events_status` ON `game_events` (`status`,`starts_at`);--> statement-breakpoint
CREATE INDEX `game_id` ON `game_events` (`game_id`);--> statement-breakpoint
CREATE INDEX `idx_points_history_user` ON `points_history` (`user_id`);--> statement-breakpoint
CREATE INDEX `ix_reaction_role_items_panel_id` ON `reaction_role_items` (`panel_id`);--> statement-breakpoint
CREATE INDEX `idx_reaction_role_panels_message` ON `reaction_role_panels` (`message_id`);--> statement-breakpoint
CREATE INDEX `idx_tasks_taken_by` ON `tasks` (`taken_by`,`taken_at`);--> statement-breakpoint
CREATE INDEX `idx_tasks_status` ON `tasks` (`status`);--> statement-breakpoint
CREATE INDEX `idx_temp_voice_owner` ON `temp_voice_channels` (`owner_id`);--> statement-breakpoint
CREATE INDEX `idx_vehicle_bookings_active` ON `vehicle_bookings` (`released_at`,`ends_at`);--> statement-breakpoint
CREATE INDEX `idx_vehicle_bookings_user` ON `vehicle_bookings` (`user_id`,`released_at`);--> statement-breakpoint
CREATE INDEX `idx_vehicle_bookings_vehicle` ON `vehicle_bookings` (`vehicle_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `idx_warnings_user` ON `warnings` (`user_id`,`active`);--> statement-breakpoint
ALTER TABLE `contract_options` ADD CONSTRAINT `contract_options_ibfk_1` FOREIGN KEY (`category_id`) REFERENCES `contract_categories`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contract_reports` ADD CONSTRAINT `contract_reports_ibfk_1` FOREIGN KEY (`category_id`) REFERENCES `contract_categories`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contract_reports` ADD CONSTRAINT `contract_reports_ibfk_2` FOREIGN KEY (`option_id`) REFERENCES `contract_options`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `contract_reports` ADD CONSTRAINT `contract_reports_ibfk_3` FOREIGN KEY (`payout_id`) REFERENCES `contract_payouts`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `game_events` ADD CONSTRAINT `game_events_ibfk_1` FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `game_participants` ADD CONSTRAINT `game_participants_ibfk_1` FOREIGN KEY (`event_id`) REFERENCES `game_events`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reaction_role_items` ADD CONSTRAINT `reaction_role_items_ibfk_1` FOREIGN KEY (`panel_id`) REFERENCES `reaction_role_panels`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `suggestion_votes` ADD CONSTRAINT `suggestion_votes_ibfk_1` FOREIGN KEY (`suggestion_id`) REFERENCES `suggestions`(`id`) ON DELETE cascade ON UPDATE no action;
