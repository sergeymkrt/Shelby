CREATE TABLE `ems_kb_articles` (
	`id` int AUTO_INCREMENT NOT NULL,
	`title` varchar(200) NOT NULL,
	`summary` varchar(500) NOT NULL DEFAULT '',
	`category` varchar(64) NOT NULL DEFAULT '',
	`body` mediumtext NOT NULL,
	`cover_key` varchar(128),
	`version` int NOT NULL DEFAULT 1,
	`author_id` bigint NOT NULL,
	`updated_by` bigint NOT NULL,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	`deleted_at` datetime(3),
	CONSTRAINT `ems_kb_articles_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_kb_related` (
	`article_id` int NOT NULL,
	`related_id` int NOT NULL,
	`position` int NOT NULL,
	CONSTRAINT `ems_kb_related_pk` PRIMARY KEY(`article_id`,`related_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_kb_sections` (
	`article_id` int NOT NULL,
	`section` varchar(8) NOT NULL,
	CONSTRAINT `ems_kb_sections_pk` PRIMARY KEY(`article_id`,`section`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `site_user_prefs` (
	`discord_id` bigint NOT NULL,
	`key` varchar(64) NOT NULL,
	`value` text NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `site_user_prefs_pk` PRIMARY KEY(`discord_id`,`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_kb_articles_updated` ON `ems_kb_articles` (`deleted_at`,`updated_at`);--> statement-breakpoint
CREATE INDEX `ix_ems_kb_sections_section` ON `ems_kb_sections` (`section`);