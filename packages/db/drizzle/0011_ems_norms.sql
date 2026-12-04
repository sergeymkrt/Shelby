CREATE TABLE `ems_norms` (
	`id` int AUTO_INCREMENT NOT NULL,
	`scope` varchar(8) NOT NULL,
	`version` int NOT NULL,
	`data` mediumtext NOT NULL,
	`author_id` bigint NOT NULL,
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `ems_norms_id` PRIMARY KEY(`id`),
	CONSTRAINT `uq_ems_norms_version` UNIQUE(`scope`,`version`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `ems_submissions` ADD `norms_version` int;