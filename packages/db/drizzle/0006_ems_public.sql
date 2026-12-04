CREATE TABLE `ems_charter_article_versions` (
	`article_id` int NOT NULL,
	`version` int NOT NULL,
	`number` varchar(16) NOT NULL,
	`title` varchar(300) NOT NULL,
	`body` mediumtext NOT NULL,
	`saved_at` datetime(3) NOT NULL,
	`saved_by` bigint,
	CONSTRAINT `ems_charter_article_versions_pk` PRIMARY KEY(`article_id`,`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_charter_articles` (
	`id` int AUTO_INCREMENT NOT NULL,
	`chapter_id` int NOT NULL,
	`number` varchar(16) NOT NULL,
	`title` varchar(300) NOT NULL DEFAULT '',
	`body` mediumtext NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`updated_at` datetime(3) NOT NULL,
	`updated_by` bigint,
	`deleted_at` datetime(3),
	CONSTRAINT `ems_charter_articles_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_charter_chapters` (
	`id` int AUTO_INCREMENT NOT NULL,
	`number` int NOT NULL,
	`title` varchar(200) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	`updated_by` bigint,
	CONSTRAINT `ems_charter_chapters_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_charter_chapters_number` UNIQUE(`number`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_cheatsheet_items` (
	`sheet_id` int NOT NULL,
	`article_id` int NOT NULL,
	`note` text NOT NULL,
	`sort` int NOT NULL DEFAULT 0,
	`seen_version` int NOT NULL,
	`added_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_cheatsheet_items_pk` PRIMARY KEY(`sheet_id`,`article_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_cheatsheets` (
	`id` int AUTO_INCREMENT NOT NULL,
	`owner_id` bigint NOT NULL,
	`title` varchar(100) NOT NULL,
	`sort` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_cheatsheets_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_price_categories` (
	`id` int AUTO_INCREMENT NOT NULL,
	`title` varchar(100) NOT NULL,
	`sort` int NOT NULL DEFAULT 0,
	CONSTRAINT `ems_price_categories_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ems_prices` (
	`id` int AUTO_INCREMENT NOT NULL,
	`category_id` int NOT NULL,
	`title` varchar(200) NOT NULL,
	`description` text NOT NULL,
	`price` int NOT NULL,
	`featured` boolean NOT NULL DEFAULT false,
	`image_key` varchar(64),
	`sort` int NOT NULL DEFAULT 0,
	`updated_at` datetime(3) NOT NULL,
	`updated_by` bigint,
	CONSTRAINT `ems_prices_id` PRIMARY KEY(`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE INDEX `ix_ems_charter_articles_chapter` ON `ems_charter_articles` (`chapter_id`);--> statement-breakpoint
CREATE INDEX `ix_ems_cheatsheet_items_article` ON `ems_cheatsheet_items` (`article_id`);--> statement-breakpoint
CREATE INDEX `ix_ems_cheatsheets_owner` ON `ems_cheatsheets` (`owner_id`,`sort`);--> statement-breakpoint
CREATE INDEX `ix_ems_prices_category` ON `ems_prices` (`category_id`,`sort`);